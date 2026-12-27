import type { JobFile, MatchReason } from './api';
import type { Word } from './fold';
import type { Roster } from './roster';

/** What one page says about whose it is. */
export interface PageEvidence {
  /** Employees whose ID is on the page. */
  ids: number[];
  /** Employees whose ID is a number that is on the page in a date and nowhere else: the 1 and the 21 of "1-Feb-21". */
  datedIds: number[];
  /** Employees whose name is on the page. */
  names: number[];
  /** The page's words that are letters only: its wording without anyone's numbers. Null for a page with no text at all. */
  wording: Set<string> | null;
}

/** The pages of a job, and what tells one employee's from another's. */
export interface Job {
  evidence: readonly PageEvidence[];
  roster: Roster;
  files: readonly JobFile[];
  /** The text of every page. */
  texts: readonly string[];
  /** Finds the listed names among the words of a text. */
  matchNames(words: readonly Word[]): number[];
}

/** A page that points at one employee. */
export interface Match {
  kind: 'match';
  employee: number;
  reason: Exclude<MatchReason, 'continuation'>;
  /** Whose names are on the page instead of the employee's. */
  otherNames: number[];
}

export type Verdict = Match | { kind: 'ambiguous'; candidates: number[] } | { kind: 'none' };

/** The one employee a page points at. Null where it points at none or at several, and for no page. */
export const matchedTo = (verdict: Verdict | undefined): number | null =>
  verdict?.kind === 'match' ? verdict.employee : null;

/** How many people of the list a page must name to be a summary of them and nobody's payslip. */
const SUMMARY_NAMES = 3;
/** How many people's payslips must name as many before that says nothing. */
const USUAL_FOR = 3;

/**
 * Tells whether most people's payslips name as many employees as a page does, because the form prints
 * who somebody reports to or who approved it. Counted on the pages that have ID and name of one person.
 */
function createNameCountTest(evidence: readonly PageEvidence[]): (names: number) => boolean {
  const mostNames = new Map<number, number>();
  for (const { ids, names } of evidence) {
    const own = ids.filter((employee) => names.includes(employee));
    if (own.length === 1) mostNames.set(own[0], Math.max(mostNames.get(own[0]) ?? 0, names.length));
  }
  const counts = [...mostNames.values()];
  return (names) => {
    const people = counts.filter((count) => count >= names).length;
    return people >= USUAL_FOR && people > counts.length / 2;
  };
}

/** The ID decides. The name confirms it, and settles a page that carries several IDs. */
function judge({ ids, datedIds, names }: PageEvidence, isUsual: (names: number) => boolean): Verdict {
  const confirmed = ids.filter((employee) => names.includes(employee));
  // A salary summary may carry one listed number among all the names, and is no more that person's for it.
  if (names.length >= SUMMARY_NAMES && !(confirmed.length === 1 && isUsual(names.length))) {
    return { kind: 'ambiguous', candidates: names };
  }
  if (ids.length > 0) {
    if (confirmed.length === 1) {
      return { kind: 'match', employee: confirmed[0], reason: 'id-and-name', otherNames: [] };
    }
    if (confirmed.length > 1) return { kind: 'ambiguous', candidates: confirmed };
    // Without a name, a number on the page is no surer than the one in a date beside it.
    if (names.length === 0 && datedIds.length > 0) {
      return { kind: 'ambiguous', candidates: [...ids, ...datedIds].sort((a, b) => a - b) };
    }
    if (ids.length === 1) return { kind: 'match', employee: ids[0], reason: 'id', otherNames: names };
    return { kind: 'ambiguous', candidates: [...new Set([...ids, ...names])].sort((a, b) => a - b) };
  }
  if (names.length === 1) return { kind: 'match', employee: names[0], reason: 'name', otherNames: [] };
  if (names.length > 1) return { kind: 'ambiguous', candidates: names };
  return { kind: 'none' };
}

/** Says of every page, by itself, whom it points at. */
export function judgePages(evidence: readonly PageEvidence[]): Verdict[] {
  const isUsual = createNameCountTest(evidence);
  return evidence.map((page) => judge(page, isUsual));
}
