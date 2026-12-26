import type { PageEvidence } from './evidence';

/** How many payslips on each side a page is compared with. */
const NEIGHBOURS = 4;
/** The share of a neighbour's form wording a page must repeat to count as the same kind of page. */
const SAME_FORM = 2 / 3;
/** Words the payslips must have in common to have a form at all: "Emp No" alone is on any kind of page. */
const FORM_WORDS = 3;

export interface FormLikeness {
  /** The page repeats the wording of a payslip near it. */
  same: boolean;
  /** The payslips have enough wording in common for that to say something. */
  known: boolean;
  /**
   * How many payslips there were to tell the form from. With one, every word on it passes for the
   * form's, the name too, so that a page may be like it but cannot be said to be unlike the form.
   */
  others: number;
}

const NONE: readonly number[] = [];

/**
 * Compares a page with the payslips around it.
 *
 * Payslips are one form filled in many times, so a page that repeats the form's wording is a
 * payslip. The wording of the form is what the `payslips`, page indexes that are ascending, share: a
 * word on two or more of them is a label, a word on one is somebody's detail. A page is never held
 * against itself, nor against the pages in `except`, which are counted once for each array given.
 */
export function createFormTest(
  evidence: readonly PageEvidence[],
  payslips: readonly number[],
): (page: number, except?: readonly number[]) => FormLikeness {
  const isPayslip = new Set(payslips);
  const countWords = (pages: Iterable<number>): Map<string, number> => {
    const counts = new Map<string, number>();
    for (const page of pages) {
      for (const word of evidence[page].wording ?? []) counts.set(word, (counts.get(word) ?? 0) + 1);
    }
    return counts;
  };
  const pagesWith = countWords(payslips);
  const left = new WeakMap<readonly number[], { pages: Set<number>; pagesWith: Map<string, number> }>();
  const leaveOut = (except: readonly number[]): { pages: Set<number>; pagesWith: Map<string, number> } => {
    let known = left.get(except);
    if (known === undefined) {
      const pages = new Set(except.filter((page) => isPayslip.has(page)));
      left.set(except, (known = { pages, pagesWith: countWords(pages) }));
    }
    return known;
  };

  return (page, except = NONE) => {
    const { wording } = evidence[page];
    const without = leaveOut(except);
    const itself = isPayslip.has(page) && !without.pages.has(page) ? 1 : 0;
    const others = payslips.length - without.pages.size - itself;
    const likeness: FormLikeness = { same: false, known: false, others };
    if (wording === null) return likeness;
    const labelFloor = Math.min(2, others);
    const isLabel = (word: string): boolean =>
      (pagesWith.get(word) ?? 0) - (without.pagesWith.get(word) ?? 0) - (wording.has(word) ? itself : 0) >= labelFloor;

    for (const neighbour of neighbours(payslips, page, without.pages)) {
      const labels = [...(evidence[neighbour].wording ?? [])].filter(isLabel);
      if (labels.length === 0) continue;
      const repeated = labels.filter((word) => wording.has(word)).length;
      if (repeated >= SAME_FORM * labels.length) likeness.same = true;
      if (labels.length >= FORM_WORDS) likeness.known = true;
      if (likeness.same && likeness.known) break;
    }
    return likeness;
  };
}

/** The payslips nearest to a page on both sides of it, without the page itself and those in `except`. */
function neighbours(payslips: readonly number[], page: number, except: ReadonlySet<number>): number[] {
  let after = 0;
  for (let end = payslips.length; after < end; ) {
    const middle = (after + end) >> 1;
    if (payslips[middle] < page) after = middle + 1;
    else end = middle;
  }
  const near: number[] = [];
  for (const [from, step] of [[after - 1, -1], [after, 1]]) {
    for (let at = from, taken = 0; at >= 0 && at < payslips.length && taken < NEIGHBOURS; at += step) {
      if (payslips[at] === page || except.has(payslips[at])) continue;
      near.push(payslips[at]);
      taken++;
    }
  }
  return near;
}
