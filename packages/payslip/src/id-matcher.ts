import { fold } from './fold';
import type { FoldedText } from './fold';

interface ListedId {
  employee: number;
  /** Distances from the end of the ID, written without spaces, at which a page may have white space. */
  gaps: Set<number>;
}

/** The rows that write one number, or 'several' when rows of the list pad that number differently. */
type Written = { as: string; rows: ListedId[] } | 'several';

const LETTER = /[\p{L}\p{M}]/u;
const DIGIT = /\p{N}/u;
const SPACE = /\s/u;
const EDGE_PUNCTUATION = /^[^\p{L}\p{M}\p{N}]+|[^\p{L}\p{M}\p{N}]+$/gu;
const ALL_DIGITS = /^[0-9]+$/;
/** The zeros in front of a number, short of its last digit: "0042" is 42, "000" is 0. */
const LEADING_ZEROS = /^0+(?=[0-9])/;
/** What ties digits into one number, date or code: "1,023.50", "30/11/2026", "MH/0012/1023". */
const DIGIT_JOINERS = '.,/:-';

/**
 * Finds the employees whose ID stands on a page as a whole token. Case does not matter, and
 * neither do spaces ("EMP 001" is "emp001", "TCS / 1044" is "tcs/1044"), with one exception: a
 * space on the page between two digits or between two letters separates two numbers or two
 * words, so "1023 4" is not 10234, unless the list writes the ID with a space there itself.
 *
 * An ID of digits only is matched as the number it is: a spreadsheet drops the leading zeros
 * that payroll software prints, so "42" on the list is "0042" on the page, and the other way
 * round. Where the list itself has the same number padded in two ways, the padding is part of
 * those IDs and each matches only as written.
 */
export function createIdMatcher(ids: readonly string[]): (page: FoldedText) => number[] {
  const listed = new Map<string, ListedId[]>();
  const numbers = new Map<string, Written>();
  let longest = 0;
  ids.forEach((id, employee) => {
    let key = '';
    let previous = '';
    const breaks: number[] = [];
    for (const char of fold(id).replace(EDGE_PUNCTUATION, '')) {
      if (SPACE.test(char)) {
        breaks.push(key.length);
        continue;
      }
      const insideRun = (LETTER.test(previous) && LETTER.test(char)) || (DIGIT.test(previous) && DIGIT.test(char));
      if (!insideRun && key !== '') breaks.push(key.length);
      key += char;
      previous = char;
    }
    if (key === '') return;
    // Counted from the end, a gap keeps its place however many zeros stand in front.
    const row: ListedId = { employee, gaps: new Set(breaks.map((at) => key.length - at)) };
    const sameKey = listed.get(key);
    if (sameKey === undefined) listed.set(key, [row]);
    else sameKey.push(row);
    longest = Math.max(longest, key.length);

    if (!ALL_DIGITS.test(key)) return;
    const value = key.replace(LEADING_ZEROS, '');
    const written = numbers.get(value);
    if (written === undefined) numbers.set(value, { as: key, rows: [row] });
    else if (written !== 'several' && written.as === key) written.rows.push(row);
    else numbers.set(value, 'several');
  });

  return ({ text, words }) => {
    const found = new Set<number>();
    // An ID starts and ends at word edges, which is what keeps "1023" out of "10234" and
    // "EMP001" out of "TEMP0012". In between it may span several words: "EMP 001", "TCS/1023".
    for (let first = 0; first < words.length; first++) {
      let key = '';
      const gaps: number[] = [];
      for (let last = first; last < words.length; last++) {
        if (last > first) {
          for (const char of text.slice(words[last - 1].end, words[last].start)) {
            if (SPACE.test(char)) gaps.push(key.length);
            else key += char;
          }
        }
        key += words[last].text;
        const value = ALL_DIGITS.test(key) ? key.replace(LEADING_ZEROS, '') : undefined;
        // Nothing listed is this long, whatever its padding, and no listed ID allows a space
        // this far from its end. Reading on only makes both worse.
        if ((value ?? key).length > longest || (gaps.length > 0 && key.length - gaps[0] >= longest)) break;
        const written = value === undefined ? undefined : numbers.get(value);
        const candidates = written !== undefined && written !== 'several' ? written.rows : listed.get(key);
        if (candidates === undefined || continuesNumber(text, words[first].start, words[last].end)) continue;
        for (const candidate of candidates) {
          if (gaps.every((gap) => candidate.gaps.has(key.length - gap))) found.add(candidate.employee);
        }
      }
    }
    return [...found].sort((a, b) => a - b);
  };
}

/** Whether text[start, end) is a piece of a longer number: the "023" of "51,023", the "30" of "30/11/2026". */
function continuesNumber(text: string, start: number, end: number): boolean {
  const joins = (digit: number, joiner: number, beyond: number): boolean =>
    DIGIT.test(text.charAt(digit)) &&
    text.charAt(joiner) !== '' &&
    DIGIT_JOINERS.includes(text.charAt(joiner)) &&
    DIGIT.test(text.charAt(beyond));
  return joins(start, start - 1, start - 2) || joins(end - 1, end, end + 1);
}
