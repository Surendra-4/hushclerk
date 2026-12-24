/** A run of letters and digits in folded text, with where it stands. */
export interface Word {
  text: string;
  start: number;
  end: number;
}

/** Page text ready for matching. */
export interface FoldedText {
  text: string;
  words: Word[];
}

// Combining marks are word characters: Indic vowel signs are marks, and a word must not break at them.
const WORD = /[\p{L}\p{M}\p{N}]+/gu;

/**
 * Brings list values and page text to one comparable form: compatibility characters resolved
 * (ligatures, full-width digits, no-break spaces), lower case, Latin accents dropped, since
 * payroll software prints "JOSE" where the list says "José", and every kind of dash a hyphen,
 * since a typesetter's "EMP–001" is the list's "EMP-001".
 */
export function fold(text: string): string {
  return text
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[\u2010-\u2015\u2212]/g, '-');
}

/** Folds text and finds its words. */
export function foldText(text: string): FoldedText {
  const folded = fold(text);
  const words: Word[] = [];
  for (const match of folded.matchAll(WORD)) {
    words.push({ text: match[0], start: match.index, end: match.index + match[0].length });
  }
  return { text: folded, words };
}
