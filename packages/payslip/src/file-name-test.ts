import type { Job, Match, Verdict } from './evidence';
import { foldText } from './fold';
import { stemOf } from './job';
import { MONTH } from './period';

const LETTERS_ONLY = /^[\p{L}\p{M}]+$/u;
const MONTH_NAME = new RegExp(`^${MONTH}$`, 'u');
/** What a file name says of the file, a title in front of a name, and the labels printed beside one: no part of a name. */
const NO_NAME = new Set(
  'pay slip slips payslip payslips salary wage wages statement copy of for the month mr mrs ms miss dr shri smt employee emp name number no id code'.split(' '),
);
/** Where "RameshKumar" and "Kumar2026" are two words. */
const JOINED = /(?<=\p{Ll})(?=\p{Lu})|(?<=\p{L})(?=\p{N})|(?<=\p{N})(?=\p{L})/gu;
/**
 * The share of the files that must be called after somebody on the list for the name of another file to
 * count against an ID. At exactly half the doubt wins, as everywhere.
 */
const NAMED_AFTER_EMPLOYEES = 1 / 2;

interface PdfName {
  words: string[];
  /** The employees whose listed name is in it. */
  employees: number[];
}

const isNameWord = (word: string): boolean => LETTERS_ONLY.test(word) && !NO_NAME.has(word) && !MONTH_NAME.test(word);

/** Whether the same words are in both, in any order: a list writes "Ramesh Kumar" and a page "KUMAR, RAMESH". */
const sameWords = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && [...a].sort().join(' ') === [...b].sort().join(' ');

/** Where `phrase` stands in `words`, its own words next to each other in any order. */
function findPhrase(words: readonly string[], phrase: readonly string[]): number[] {
  const wanted = new Set(phrase);
  const found: number[] = [];
  for (let start = 0; start + phrase.length <= words.length; start++) {
    if (!wanted.has(words[start]) || !wanted.has(words[start + phrase.length - 1])) continue;
    if (sameWords(words.slice(start, start + phrase.length), phrase)) found.push(start);
  }
  return found;
}

/** Whether two words may stand for each other in a name: "R" for "Ramesh". */
const mayBe = (a: string, b: string): boolean =>
  a === b || (a.length === 1 && b.startsWith(a)) || (b.length === 1 && a.startsWith(b));

/** Whether a name stands in `words`, whole or with initials for some of it: "Kavita Pillai" as "K. Pillai". */
const hasName = (words: readonly string[], name: readonly string[]): boolean =>
  findPhrase(words, name).length > 0 ||
  words.some((_, start) => {
    const there = words.slice(start, start + name.length);
    return there.length === name.length && there.every((word, at) => mayBe(word, name[at])) && there.some((word, at) => word.length > 1 && word === name[at]);
  });

/**
 * Tells the pages that match one employee while their file is named after somebody else. Tally names
 * each file after the employee, and other programs can.
 *
 * What a file is called is never a reason to give a page to anyone, only to doubt a match, and only
 * where the name says something: "payslips-oct.pdf" and "scan0001.pdf" name nobody. So a page is
 * doubted in two cases.
 *
 * - It has the employee's name and not the ID, and its file has the name of another employee, or a longer
 *   name with that one inside it, which the page prints as well: "Ramesh Kumar Singh.pdf" is not the
 *   payslip of Ramesh Kumar.
 * - Whatever it has, where the files are named after the employees: its file has the name of another
 *   employee, or a name that the page prints and most other files do not. The payslip in "Zubin
 *   Mistry.pdf" that says "Reporting to: Priya Nair (EMP003)" is not hers.
 *
 * A file with the pages of several people is a bundle, whose name says nothing of any one page.
 */
export function createFileNameTest(
  { texts, roster, files, matchNames }: Job,
  verdicts: readonly Verdict[],
  fileOf: readonly number[],
): (page: number, match: Match) => boolean {
  const names: PdfName[] = files.map(({ name }) => {
    const { words } = foldText(stemOf(name).normalize('NFC').replace(JOINED, ' '));
    return { words: words.map(({ text }) => text), employees: matchNames(words) };
  });
  const peopleIn = files.map(() => new Set<number>());
  const confirmedIn = files.map(() => new Set<number>());
  for (const [page, verdict] of verdicts.entries()) {
    if (verdict.kind !== 'match') continue;
    peopleIn[fileOf[page]].add(verdict.employee);
    if (verdict.reason === 'id-and-name') confirmedIn[fileOf[page]].add(verdict.employee);
  }

  /** The files that may be one person's. */
  const single = [...files.keys()].filter((file) => peopleIn[file].size <= 1);
  const isNamed = (file: number): boolean => names[file].employees.length > 0;
  const isNamedAfterOwner = (file: number): boolean => [...confirmedIn[file]].every((employee) => names[file].employees.includes(employee));
  const confirmed = single.filter((file) => confirmedIn[file].size > 0);
  const atLeast = (some: readonly number[], all: readonly number[]): boolean => some.length >= NAMED_AFTER_EMPLOYEES * all.length;
  // Most have a listed name, and it is that of the employee whose ID and name are inside, where both are.
  const namesExpected = files.length > 1 && atLeast(single.filter(isNamed), single) && atLeast(confirmed.filter(isNamedAfterOwner), confirmed);

  const wordsOfPages = new Map<number, string[]>();
  const wordsOf = (page: number): string[] => {
    let words = wordsOfPages.get(page);
    if (words === undefined) wordsOfPages.set(page, (words = foldText(texts[page]).words.map(({ text }) => text)));
    return words;
  };
  const prints = (page: number, phrase: readonly string[]): boolean => findPhrase(wordsOf(page), phrase).length > 0;
  /** Whether a page prints a name, whole or with initials. */
  const printsName = (page: number, name: readonly string[]): boolean => hasName(wordsOf(page), name);

  const pagesIn = files.map((): number[] => []);
  for (const [page, file] of fileOf.entries()) pagesIn[file].push(page);
  /** Whether most other files print the phrase too, as they do the name of the company. */
  const isCommon = (phrase: readonly string[], file: number): boolean => {
    const others = pagesIn.filter((_, other) => other !== file);
    return 2 * others.filter((pages) => pages.some((page) => printsName(page, phrase))).length >= others.length;
  };

  let listedWords: Set<string> | undefined;
  const isListedWord = (word: string): boolean => {
    listedWords ??= new Set(roster.names.flatMap((name) => foldText(name).words.map(({ text }) => text)));
    return listedWords.has(word);
  };

  /** Whether the file's name goes on where the employee's ends, or begins before it. */
  const isLongerName = (page: number, own: readonly string[], alone: boolean): boolean => {
    const { words } = names[fileOf[page]];
    return findPhrase(words, own).some((start) =>
      [...words.slice(0, start).slice(-1), ...words.slice(start + own.length).slice(0, 1)].some(
        (beside) => isNameWord(beside) && ((alone && isListedWord(beside)) || prints(page, [...own, beside])),
      ),
    );
  };

  /** Whether the file's name has words that the page prints, most other files do not, and the employee is not called. */
  const isStrangersName = (page: number, own: readonly string[]): boolean => {
    const file = fileOf[page];
    const runs: string[][] = [[]];
    for (const word of names[file].words) {
      if (isNameWord(word)) runs[runs.length - 1].push(word);
      else runs.push([]);
    }
    return runs.some((run) => {
      const foreign = (word: string): boolean => !own.some((ownWord) => mayBe(word, ownWord));
      if (!run.some(foreign)) {
        // "R Kumar" may be Ramesh Kumar, but nothing says that "Sunil Kumar" is S. K. Iyer.
        const isOwn = run.some((word) => word.length > 1 && own.includes(word));
        return run.length > 0 && !isOwn && printsName(page, run) && !isCommon(run, file);
      }
      for (let length = run.length; length > 0; length--) {
        for (let start = 0; start + length <= run.length; start++) {
          const phrase = run.slice(start, start + length);
          if (phrase.some(foreign) && printsName(page, phrase) && !isCommon(phrase, file)) return true;
        }
      }
      return false;
    });
  };

  return (page, { employee, reason }) => {
    const file = fileOf[page];
    const people = peopleIn[file];
    const alone = people.size === 1;
    const { employees } = names[file];
    if (!employees.includes(employee)) {
      // With the pages of two people it is the second one's that are doubted. More are a bundle, and the name is whose it is.
      const isAnothers = employees.length > 0 && (alone || (people.size === 2 && employees.some((other) => people.has(other))));
      if (isAnothers && (namesExpected || reason === 'name')) return true;
    }
    const own = foldText(roster.names[employee]).words.map(({ text }) => text);
    if (own.length === 0) return false;
    if (namesExpected && alone && employees.length === 0 && isStrangersName(page, own)) return true;
    return reason === 'name' && isLongerName(page, own, alone);
  };
}
