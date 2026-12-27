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
 * How many employees the files must be called after, as a share of the files that may be one person's, for
 * the name of a file to count against an ID. At exactly half the doubt wins, as everywhere.
 */
const NAMED_AFTER_EMPLOYEES = 1 / 2;

export interface FileNameTest {
  /** Whether the page matches one employee while its file is named after somebody else. */
  isNamedAfterAnother(page: number, match: Match): boolean;
  /** The employees whose listed name is in the name of a file. */
  namedAfter(file: number): readonly number[];
  /** Whether a file is named after an employee and has no page that matches anybody else. */
  isOwnFile(file: number, employee: number): boolean;
}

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
  { evidence, texts, roster, files, matchNames }: Job,
  verdicts: readonly Verdict[],
  fileOf: readonly number[],
): FileNameTest {
  const names: PdfName[] = files.map(({ name }) => {
    const { words } = foldText(stemOf(name).normalize('NFC').replace(JOINED, ' '));
    return { words: words.map(({ text }) => text), employees: matchNames(words) };
  });
  const peopleIn = files.map(() => new Set<number>());
  for (const [page, verdict] of verdicts.entries()) {
    if (verdict.kind === 'match') peopleIn[fileOf[page]].add(verdict.employee);
  }
  // Named after employees the files have a name each, and not all the name of the clerk who sent them.
  const single = names.filter((_, file) => peopleIn[file].size <= 1);
  const named = new Set(single.flatMap(({ employees }) => employees));
  const namesExpected = files.length > 1 && named.size >= NAMED_AFTER_EMPLOYEES * single.length;

  const wordsOfPages = new Map<number, string[]>();
  const wordsOf = (page: number): string[] => {
    let words = wordsOfPages.get(page);
    if (words === undefined) wordsOfPages.set(page, (words = foldText(texts[page]).words.map(({ text }) => text)));
    return words;
  };
  const prints = (page: number, phrase: readonly string[]): boolean => findPhrase(wordsOf(page), phrase).length > 0;
  /** Whether a page prints a name, whole or with initials. The set of its words answers for most pages. */
  const printsName = (page: number, name: readonly string[]): boolean =>
    name.some((word) => evidence[page].wording?.has(word)) && hasName(wordsOf(page), name);

  const filesWith = new Map<string, Set<number>>();
  /** Whether most other files print the phrase too, as they do the name of the company. */
  const isCommon = (phrase: readonly string[], file: number): boolean => {
    const key = phrase.join(' ');
    let printing = filesWith.get(key);
    if (printing === undefined) {
      printing = new Set(fileOf.filter((_, page) => printsName(page, phrase)));
      filesWith.set(key, printing);
    }
    return 2 * (printing.size - (printing.has(file) ? 1 : 0)) >= files.length - 1;
  };

  let listedWords: Set<string> | undefined;
  const isListedWord = (word: string): boolean => {
    listedWords ??= new Set(roster.names.flatMap((name) => foldText(name).words.map(({ text }) => text)));
    return listedWords.has(word);
  };

  const wordsOfName = (employee: number): string[] => foldText(roster.names[employee]).words.map(({ text }) => text);

  /** Whether the file's name goes on where the employee's ends, or begins before it. */
  const isLongerName = (page: number, employee: number): boolean => {
    const own = wordsOfName(employee);
    const { words } = names[fileOf[page]];
    const alone = peopleIn[fileOf[page]].size === 1;
    return findPhrase(words, own).some((start) =>
      [...words.slice(0, start).slice(-1), ...words.slice(start + own.length).slice(0, 1)].some(
        (beside) => isNameWord(beside) && ((alone && isListedWord(beside)) || prints(page, [...own, beside])),
      ),
    );
  };

  /** Whether the file's name has words that the page prints, most other files do not, and the employee is not called. */
  const isStrangersName = (page: number, employee: number): boolean => {
    const own = wordsOfName(employee);
    // Of an employee without a name on the list nothing says that the name of the file is not theirs.
    if (own.length === 0) return false;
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

  const isNamedAfterAnother = (page: number, { employee, reason }: Match): boolean => {
    const file = fileOf[page];
    const people = peopleIn[file];
    const { employees } = names[file];
    if (employees.includes(employee)) return reason === 'name' && isLongerName(page, employee);

    // A file is somebody's own when its pages match one person, or two of whom it is named after one. Where a
    // page has an ID or a name alone, it may be a third person's.
    const isOnes = people.size === 1 || (people.size === 2 && employees.some((other) => people.has(other)));
    const mayBeOnes = isOnes || (people.size === 2 && reason !== 'id-and-name');
    const isAnothers = employees.length > 0;
    if (namesExpected && mayBeOnes && (isAnothers || isStrangersName(page, employee))) return true;
    return reason === 'name' && isAnothers && isOnes;
  };
  return {
    isNamedAfterAnother,
    namedAfter: (file) => names[file].employees,
    isOwnFile: (file, employee) => names[file].employees.includes(employee) && peopleIn[file].size === 1 && peopleIn[file].has(employee),
  };
}
