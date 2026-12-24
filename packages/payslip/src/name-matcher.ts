import { foldText } from './fold';
import type { Word } from './fold';

interface Hit {
  employee: number;
  start: number;
  end: number;
}

/** The same words in any order give the same key: "KUMAR, RAMESH" and "Ramesh Kumar". */
const orderFree = (words: readonly string[]): string => [...words].sort().join(' ');

/**
 * Finds the employees whose name stands on a page: all the words of the name next to each other,
 * in any order, whatever the case and punctuation between them.
 *
 * A name inside a longer listed name does not count where the longer one matches: on the page of
 * "Ramesh Kumar Singh" there is no match for "Ramesh Kumar".
 */
export function createNameMatcher(names: readonly string[]): (words: readonly Word[]) => number[] {
  const listed = new Map<string, number[]>();
  const vocabulary = new Set<string>();
  const lengths = new Set<number>();
  names.forEach((name, employee) => {
    const words = foldText(name).words.map((word) => word.text);
    if (words.length === 0) return;
    const key = orderFree(words);
    const sameName = listed.get(key);
    if (sameName === undefined) listed.set(key, [employee]);
    else sameName.push(employee);
    for (const word of words) vocabulary.add(word);
    lengths.add(words.length);
  });

  return (words) => {
    // known[i] counts the listed-name words among the first i words, so a stretch of the page
    // that holds any other word is skipped without building its key.
    const known = [0];
    for (const word of words) known.push(known[known.length - 1] + (vocabulary.has(word.text) ? 1 : 0));

    const hits: Hit[] = [];
    for (const length of lengths) {
      for (let start = 0, end = length; end <= words.length; start++, end++) {
        if (known[end] - known[start] !== length) continue;
        const employees = listed.get(orderFree(words.slice(start, end).map((word) => word.text)));
        if (employees !== undefined) for (const employee of employees) hits.push({ employee, start, end });
      }
    }

    const found = new Set<number>();
    for (const hit of hits) {
      const insideLonger = hits.some(
        (other) => other.start <= hit.start && hit.end <= other.end && other.end - other.start > hit.end - hit.start,
      );
      if (!insideLonger) found.add(hit.employee);
    }
    return [...found].sort((a, b) => a - b);
  };
}
