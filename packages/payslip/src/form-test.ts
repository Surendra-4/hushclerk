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
}

const NONE: readonly number[] = [];

/**
 * Compares a page with the payslips around it in its file, and with the first page of every other file
 * that begins with a payslip. Where a file comes in the job is an accident of its name, so no other file
 * is nearer than the rest. One page of each is enough, since a file is most often one program's work; and
 * a later page is not taken, because it may be anything that goes with a payslip.
 *
 * Payslips are one form filled in many times, so a page that repeats the form's wording is a
 * payslip. The wording of the form is what the `payslips`, page indexes that are ascending, share: a
 * word on two or more of them is a label, a word on one is somebody's detail. A page is never held
 * against itself, nor against the pages in `except`, which are counted once for each array given.
 * `fileOf` is the file of every page of the job.
 */
export function createFormTest(
  evidence: readonly PageEvidence[],
  payslips: readonly number[],
  fileOf: readonly number[],
): (page: number, except?: readonly number[]) => FormLikeness {
  const isPayslip = new Set(payslips);
  const inFiles = new Map<number, number[]>();
  for (const page of payslips) {
    const own = inFiles.get(fileOf[page]);
    if (own === undefined) inFiles.set(fileOf[page], [page]);
    else own.push(page);
  }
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

  const firstPages = payslips.filter((page) => fileOf[page] !== fileOf[page - 1]);
  function* neighbours(page: number, except: ReadonlySet<number>): Generator<number> {
    yield* nearest(inFiles.get(fileOf[page]) ?? NONE, page, except);
    for (const first of firstPages) if (fileOf[first] !== fileOf[page] && !except.has(first)) yield first;
  }

  /** The words of a payslip, and how many of the payslips have each. Kept, since a page may be compared with hundreds. */
  const formWords = new Map<number, [word: string, count: number][]>();
  const formWordsOf = (page: number): [word: string, count: number][] => {
    let known = formWords.get(page);
    if (known === undefined) {
      known = Array.from(evidence[page].wording ?? [], (word) => [word, pagesWith.get(word) ?? 0]);
      formWords.set(page, known);
    }
    return known;
  };

  return (page, except = NONE) => {
    const { wording } = evidence[page];
    const without = leaveOut(except);
    const itself = isPayslip.has(page) && !without.pages.has(page) ? 1 : 0;
    const others = payslips.length - without.pages.size - itself;
    const likeness: FormLikeness = { same: false, known: false };
    if (wording === null) return likeness;
    const labelFloor = Math.min(2, others);

    for (const neighbour of neighbours(page, without.pages)) {
      let labels = 0;
      let repeated = 0;
      for (const [word, count] of formWordsOf(neighbour)) {
        const isHere = wording.has(word);
        if (count - (without.pagesWith.get(word) ?? 0) - (isHere ? itself : 0) < labelFloor) continue;
        labels++;
        if (isHere) repeated++;
      }
      if (labels === 0) continue;
      if (repeated >= SAME_FORM * labels) likeness.same = true;
      if (labels >= FORM_WORDS) likeness.known = true;
      if (likeness.same && likeness.known) break;
    }
    return likeness;
  };
}

/** The payslips nearest to a page on both sides of it, without the page itself and those in `except`. */
function nearest(payslips: readonly number[], page: number, except: ReadonlySet<number>): number[] {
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
