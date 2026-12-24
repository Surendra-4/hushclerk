import type { AnalysisProblem, MatchReason, PageMatch } from './api';
import { nameList, pageNumbers, pagesSubject } from './describe';
import type { Roster } from './roster';

/** What one page says about whose it is. */
export interface PageEvidence {
  /** Employees whose ID is on the page. */
  ids: number[];
  /** Employees whose name is on the page. */
  names: number[];
  /** The page's words that are letters only: its wording without anyone's numbers. Null for a page with no text at all. */
  wording: Set<string> | null;
}

type Verdict =
  | { kind: 'match'; employee: number; reason: Exclude<MatchReason, 'continuation'>; otherNames: number[] }
  | { kind: 'ambiguous'; candidates: number[] }
  | { kind: 'none' };

/** How many identified pages on each side an unidentified page is compared with. */
const NEIGHBOURS = 4;
/** The share of a neighbour's form wording a page must repeat to count as the same kind of page. */
const SAME_FORM = 2 / 3;

const one = (items: readonly unknown[]): boolean => items.length === 1;

/** The ID decides. The name confirms it, and settles a page that carries several IDs. */
function judge({ ids, names }: PageEvidence): Verdict {
  if (ids.length > 0) {
    const confirmed = ids.filter((employee) => names.includes(employee));
    if (confirmed.length === 1) {
      return { kind: 'match', employee: confirmed[0], reason: 'id-and-name', otherNames: [] };
    }
    if (confirmed.length > 1) return { kind: 'ambiguous', candidates: confirmed };
    if (ids.length === 1) return { kind: 'match', employee: ids[0], reason: 'id', otherNames: names };
    return { kind: 'ambiguous', candidates: [...new Set([...ids, ...names])].sort((a, b) => a - b) };
  }
  if (names.length === 1) return { kind: 'match', employee: names[0], reason: 'name', otherNames: [] };
  if (names.length > 1) return { kind: 'ambiguous', candidates: names };
  return { kind: 'none' };
}

/**
 * Tells a payslip that identifies no one on the list from a cover sheet or a second page.
 *
 * Payslips are one form filled in many times, so a page that repeats the form's wording is a
 * payslip. The wording of the form is what the pages matched to one employee share: a word on
 * two or more of them is a label, a word on one is somebody's detail.
 */
function createFormTest(evidence: readonly PageEvidence[], verdicts: readonly Verdict[]): (page: number) => boolean {
  const identified = verdicts.flatMap((verdict, page) => (verdict.kind === 'match' ? [page] : []));
  const pagesWith = new Map<string, number>();
  for (const page of identified) {
    for (const word of evidence[page].wording ?? []) pagesWith.set(word, (pagesWith.get(word) ?? 0) + 1);
  }
  const labelFloor = Math.min(2, identified.length);
  const labelsOf = (page: number): string[] =>
    [...(evidence[page].wording ?? [])].filter((word) => (pagesWith.get(word) ?? 0) >= labelFloor);

  return (page) => {
    const wording = evidence[page].wording;
    if (wording === null) return false;
    // `identified` is ascending; the neighbours are the entries around where `page` would sit.
    const after = identified.findIndex((other) => other > page);
    const split = after === -1 ? identified.length : after;
    return identified.slice(Math.max(0, split - NEIGHBOURS), split + NEIGHBOURS).some((neighbour) => {
      const labels = labelsOf(neighbour);
      const repeated = labels.filter((word) => wording.has(word)).length;
      return labels.length > 0 && repeated >= SAME_FORM * labels.length;
    });
  };
}

/** Gives every page its employee and lists what a person must look at. */
export function assignPages(
  evidence: readonly PageEvidence[],
  roster: Roster,
): { pages: PageMatch[]; problems: AnalysisProblem[] } {
  const verdicts = evidence.map(judge);
  const readsLikePayslip = createFormTest(evidence, verdicts);
  const people = (employees: readonly number[]): string => nameList(employees.map(roster.label));

  const pages: PageMatch[] = [];
  const noText: number[] = [];
  const unmatched: number[] = [];
  const unlisted: number[] = [];
  const perPage: AnalysisProblem[] = [];
  // Whose payslip the walk is inside: an employee, a page nobody could be chosen for, someone
  // missing from the list, or nothing yet.
  let owner: number | 'undecided' | 'stranger' | 'nobody' = 'nobody';

  for (const [page, verdict] of verdicts.entries()) {
    if (verdict.kind === 'match') {
      owner = verdict.employee;
      pages.push({ employee: verdict.employee, reason: verdict.reason });
      if (verdict.otherNames.length > 0) {
        perPage.push({
          kind: 'id-name-conflict',
          message: `Page ${page + 1} has the ID of ${roster.label(verdict.employee)} but the name of ${people(verdict.otherNames)}. It is assigned by the ID.`,
          pages: [page],
          employees: [verdict.employee, ...verdict.otherNames],
        });
      }
      continue;
    }
    if (verdict.kind === 'ambiguous') {
      owner = 'undecided';
      pages.push({ employee: null, reason: null });
      const { candidates } = verdict;
      perPage.push({
        kind: 'ambiguous-page',
        message:
          candidates.length > 2
            ? `Page ${page + 1} names ${candidates.length} employees, as a summary sheet does. It is left out.`
            : `Page ${page + 1} matches both ${people(candidates)}. It is left out until you choose.`,
        pages: [page],
        employees: candidates,
      });
      continue;
    }

    const blank = evidence[page].wording === null;
    if (blank) noText.push(page);
    else if (readsLikePayslip(page)) owner = 'stranger';

    if (typeof owner === 'number') {
      pages.push({ employee: owner, reason: 'continuation' });
      continue;
    }
    pages.push({ employee: null, reason: null });
    if (!blank) (owner === 'stranger' ? unlisted : unmatched).push(page);
  }

  const problems: AnalysisProblem[] = [];
  if (noText.length > 0) {
    problems.push({
      kind: 'no-text',
      message:
        noText.length === pages.length
          ? 'This PDF contains no text, only pictures of pages: it is a scan. Scanned pages cannot be read here, so they cannot be matched to employees.'
          : `${pagesSubject(noText)} ${one(noText) ? 'contains' : 'contain'} no text, as a scanned page does, and cannot be read here.`,
      pages: noText,
      employees: [],
    });
  }
  if (unmatched.length > 0) {
    problems.push({
      kind: 'unmatched-page',
      message: `${pagesSubject(unmatched)} ${one(unmatched) ? 'matches' : 'match'} no one on the list and will be left out.`,
      pages: unmatched,
      employees: [],
    });
  }
  if (unlisted.length > 0) {
    problems.push({
      kind: 'unlisted-payslip',
      message: one(unlisted)
        ? `${pagesSubject(unlisted)} looks like the payslip of someone who is not on the list. It is left out, not added to the employee before it.`
        : `${pagesSubject(unlisted)} look like payslips of people who are not on the list. They are left out, not added to the employee before them.`,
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
      missing.push(employee);
    } else if (own[own.length - 1] - own[0] >= own.length) {
      problems.push({
        kind: 'split-employee',
        message: `${roster.label(employee)} appears in separate places: pages ${pageNumbers(own)}.`,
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
