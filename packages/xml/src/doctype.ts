import { isSpace } from './chars';
import { XmlSyntaxError } from './error';

const QUOT = 34;
const APOS = 39;
const LT = 60;
const GT = 62;
const QUESTION = 63;
const SUBSET_OPEN = 91;
const SUBSET_CLOSE = 93;

/**
 * Offset just past the `>` that ends the DOCTYPE declaration starting at `start`.
 *
 * The declaration ends at the first `>` outside its internal subset. Inside the subset every `>`
 * belongs to a declaration, and a `]` or `>` may also sit in a quoted literal, a comment or a
 * processing instruction, so those are skipped whole.
 */
export function doctypeEnd(src: string, start: number): number {
  const n = src.length;
  let i = start + 9;
  if (i < n && !isSpace(src.charCodeAt(i))) {
    throw new XmlSyntaxError('Expected white space after "<!DOCTYPE"', i);
  }
  let inSubset = false;
  while (i < n) {
    const c = src.charCodeAt(i);
    let close = i;
    if (c === QUOT || c === APOS) {
      close = src.indexOf(c === QUOT ? '"' : "'", i + 1);
    } else if (inSubset && c === LT && src.startsWith('!--', i + 1)) {
      close = src.indexOf('-->', i + 4);
      if (close >= 0) close += 2;
    } else if (inSubset && c === LT && src.charCodeAt(i + 1) === QUESTION) {
      close = src.indexOf('?>', i + 2);
      if (close >= 0) close += 1;
    } else if (c === SUBSET_OPEN) {
      inSubset = true;
    } else if (c === SUBSET_CLOSE) {
      inSubset = false;
    } else if (c === GT && !inSubset) {
      return i + 1;
    }
    if (close < 0) break;
    i = close + 1;
  }
  throw new XmlSyntaxError('Unterminated DOCTYPE', start);
}
