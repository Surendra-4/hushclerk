import type { PageEvidence } from './evidence';

/** How many payslips on each side a page is compared with in its file. */
const NEIGHBOURS = 4;
/** The share of a payslip's form wording a page must repeat to count as the same kind of page. */
const SAME_FORM = 2 / 3;
/** Words the payslips must have in common to have a form at all: "Emp No" alone is on any kind of page. */
const FORM_WORDS = 3;
/** How many forms are remembered by one payslip each, to hold a page against first. */
const MODELS = 4;

export interface FormLikeness {
  /** The page repeats the wording of a payslip. */
  same: boolean;
  /** The payslips have enough wording in common for that to say something. */
  known: boolean;
}

/** The likeness of a page held against every payslip there is for it, with how many there were. */
export interface FormComparison extends FormLikeness {
  /**
   * How many payslips there were to tell the form from. With one, every word on it passes for the
   * form's, the name too, so that a page may be like it but cannot be said to be unlike the form.
   */
  others: number;
  /**
   * How many payslips could vouch that this is one, and how many of them it reads like. Those near it in
   * its file can, and those that open another file; one further down another file may itself be a later
   * page that a stray number matched, like this one.
   */
  vouching: number;
  alike: number;
}

export interface FormTest {
  /** Whether the page reads like a payslip. It goes no further than the first that says so. */
  reads(page: number): FormLikeness;
  /** The page held against all of them but the ones in `except`, which are counted once for each array given. */
  compare(page: number, except?: readonly number[]): FormComparison;
}

/** A word count over some pages, and which pages they were. */
interface Counted {
  pages: ReadonlySet<number>;
  pagesWith: ReadonlyMap<string, number>;
}

const NONE: readonly number[] = [];

/**
 * Compares a page with the payslips around it in its file, and with the payslips of every other file:
 * where a file comes in the job is an accident of its name, so none of them is nearer than the rest. Of
 * those only the page that opens somebody's payslip counts, wherever in the file it stands. The pages
 * after it may be anything that goes with a payslip, and so may a page of this file that is like them.
 *
 * Payslips are one form filled in many times, so a page that repeats the form's wording is a
 * payslip. The wording of the form is what the `payslips`, page indexes that are ascending, share: a
 * word on two or more of them is a label, a word on one is somebody's detail. A page is never held
 * against itself. `fileOf` is the file of every page of the job, and `employeeOf` whose payslip a page matches.
 */
export function createFormTest(
  evidence: readonly PageEvidence[],
  payslips: readonly number[],
  fileOf: readonly number[],
  employeeOf: (page: number) => number | null,
): FormTest {
  const isPayslip = new Set(payslips);
  const inFiles = new Map<number, number[]>();
  for (const page of payslips) {
    const own = inFiles.get(fileOf[page]);
    if (own === undefined) inFiles.set(fileOf[page], [page]);
    else own.push(page);
  }
  const count = (pages: Iterable<number>): Counted => {
    const pagesWith = new Map<string, number>();
    for (const page of pages) {
      for (const word of evidence[page].wording ?? []) pagesWith.set(word, (pagesWith.get(word) ?? 0) + 1);
    }
    return { pages: new Set(pages), pagesWith };
  };
  const { pagesWith } = count(payslips);
  const left = new WeakMap<readonly number[], Counted>();
  const leaveOut = (except: readonly number[]): Counted => {
    let known = left.get(except);
    if (known === undefined) left.set(except, (known = count(except.filter((page) => isPayslip.has(page)))));
    return known;
  };
  const opens = (page: number): boolean => opensFile(page, fileOf) || employeeOf(page - 1) !== employeeOf(page);
  let otherFiles: OtherFiles | undefined;
  /** A payslip of each form that pages of other files have read like. Most pages read like one of them, and need no other. */
  const models: number[] = [];

  /** Holds a page against the payslips there are for it: against all, or `quick`, until it is known to read like one. */
  const compare = (page: number, except: readonly number[], quick: boolean): FormComparison => {
    const { wording } = evidence[page];
    const file = fileOf[page];
    const without = leaveOut(except);
    const itself = isPayslip.has(page) && !without.pages.has(page) ? 1 : 0;
    const others = payslips.length - without.pages.size - itself;
    const likeness: FormComparison = { same: false, known: false, others, vouching: 0, alike: 0 };
    if (wording === null) return likeness;
    const labelFloor = Math.min(2, others);
    /** Takes the word of one payslip. True where the page reads like it, and it has a form. */
    const hear = (labels: number, repeated: number, vouches: boolean): boolean => {
      if (labels === 0) return false;
      const same = repeated >= SAME_FORM * labels;
      if (same) likeness.same = true;
      if (labels < FORM_WORDS) return false;
      likeness.known = true;
      if (vouches) likeness.vouching++;
      if (vouches && same) likeness.alike++;
      return same;
    };
    const holdAgainst = (payslip: number): boolean => {
      let labels = 0;
      let repeated = 0;
      for (const word of evidence[payslip].wording ?? []) {
        const isHere = wording.has(word);
        const has = (pagesWith.get(word) ?? 0) - (without.pagesWith.get(word) ?? 0) - (isHere ? itself : 0);
        if (has < labelFloor) continue;
        labels++;
        if (isHere) repeated++;
      }
      return hear(labels, repeated, true);
    };

    for (const neighbour of nearest(inFiles.get(file) ?? NONE, page, without.pages)) {
      if (holdAgainst(neighbour) && quick) return likeness;
    }
    if (inFiles.size === (inFiles.has(file) ? 1 : 0)) return likeness;
    if (quick && models.some((model) => fileOf[model] !== file && holdAgainst(model))) return likeness;
    otherFiles ??= createOtherFiles(evidence, payslips.filter(opens), fileOf, pagesWith);
    let model: number | undefined;
    otherFiles({ wording, file, without, itself, labelFloor }, (opening, labels, repeated) => {
      if (hear(labels, repeated, opensFile(opening, fileOf))) model ??= opening;
    });
    if (quick && model !== undefined && models.length < MODELS) models.push(model);
    return likeness;
  };

  return { reads: (page) => compare(page, NONE, true), compare: (page, except = NONE) => compare(page, except, false) };
}

interface Asked {
  wording: ReadonlySet<string>;
  file: number;
  without: Counted;
  itself: number;
  labelFloor: number;
}

const opensFile = (page: number, fileOf: readonly number[]): boolean => fileOf[page - 1] !== fileOf[page];

/** Tells `see` of every opening page in another file than the asked one, with its labels and how many of them the page repeats. */
type OtherFiles = (asked: Asked, see: (opening: number, labels: number, repeated: number) => void) => void;

/**
 * Holds a page against the opening pages of all payslips at once. A job may be thousands of files, so it
 * goes by the words of the page to the payslips that have them, and not from payslip to payslip.
 */
function createOtherFiles(
  evidence: readonly PageEvidence[],
  openings: readonly number[],
  fileOf: readonly number[],
  pagesWith: ReadonlyMap<string, number>,
): OtherFiles {
  /** For each word the openings that have it, as positions in `openings`. */
  const holders = new Map<string, number[]>();
  /** How many words of each opening are on as many payslips as the index says, or more. */
  const wordsOn = [0, 1, 2].map(() => new Int32Array(openings.length));
  openings.forEach((page, at) => {
    for (const word of evidence[page].wording ?? []) {
      const holding = holders.get(word);
      if (holding === undefined) holders.set(word, [at]);
      else holding.push(at);
      const pages = pagesWith.get(word) ?? 0;
      wordsOn.forEach((counts, floor) => {
        if (pages >= floor) counts[at]++;
      });
    }
  });
  const labels = new Int32Array(openings.length);
  const repeated = new Int32Array(openings.length);

  return ({ wording, file, without, itself, labelFloor }, see) => {
    labels.set(wordsOn[labelFloor]);
    repeated.fill(0);
    /** A word that the payslips have often enough only with the ones that do not count here. */
    const isNoLabel = (word: string): void => {
      if ((pagesWith.get(word) ?? 0) >= labelFloor) for (const at of holders.get(word) ?? NONE) labels[at]--;
    };
    for (const word of wording) {
      const pages = (pagesWith.get(word) ?? 0) - (without.pagesWith.get(word) ?? 0) - itself;
      if (pages < labelFloor) isNoLabel(word);
      else for (const at of holders.get(word) ?? NONE) repeated[at]++;
    }
    for (const [word, gone] of without.pagesWith) {
      if (!wording.has(word) && (pagesWith.get(word) ?? 0) - gone < labelFloor) isNoLabel(word);
    }
    openings.forEach((page, at) => {
      if (fileOf[page] !== file && !without.pages.has(page)) see(page, labels[at], repeated[at]);
    });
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
