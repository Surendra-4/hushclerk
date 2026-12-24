import { decodeEntities, type NsScanner } from '@odt/xml';
import { readLeaf } from '../common/elements';
import type { PartSession, TextSlot } from '../core/contract';
import type { MatchLocation } from '../types';
import { encodeXstring } from './xstring';

/** One character of a header string, and the source range that writes it. */
interface Unit {
  char: string;
  start: number;
  end: number;
}

const REFERENCE = /&(?:#[0-9]+|#x[0-9A-Fa-f]+|lt|gt|amp|quot|apos);/y;
const XSTRING_CODE = /_x([0-9A-Fa-f]{4})_/y;
const SURROGATE_PAIR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/y;
/** What follows &K: a colour as RRGGBB, or a theme colour with its tint, as in "01+000". */
const COLOUR = /^(?:[0-9A-Fa-f]{6}|[0-9]{2}[+-][0-9]{3})$/;
const DIGIT = /^[0-9]$/;

const UNUSUAL_FORM = 'it is stored in an unusual form; change it in Excel';

/** The most characters Excel allows in a header or footer string, codes included. */
const LONGEST_HEADER = 255;
const LENGTH_REASON = 'it would grow past the 255 characters Excel allows in a header or footer; change it in Excel';

/**
 * Walks one page header or footer, from its start tag through its end tag (ECMA-376 Part 1
 * §18.3.1.46). The string mixes text with codes that begin with `&`: `&L`, `&C` and `&R` open the
 * three sections, `&P` is the page number, `&"Arial,Bold"` and `&12` set the font, `&K` and six
 * characters the colour, and `&&` is a literal ampersand. Each code is a boundary, so a match
 * lies within one stretch of literal text.
 */
export function walkHeaderFooter(session: PartSession, scanner: NsScanner, where: MatchLocation): void {
  const leaf = readLeaf(scanner);
  if (leaf === undefined || leaf.text === '') return;
  // Offsets into the string are worked out from plain character data: no CDATA section, no comment.
  if (session.src.indexOf('<', leaf.start) < leaf.end) {
    session.leftUnchanged(where, leaf.text, UNUSUAL_FORM);
    return;
  }
  const units = unitsOf(session.src, leaf.start, leaf.end);
  const { pieces, afterSize } = piecesOf(units);
  if (pieces.every((piece) => piece === null)) return;
  // The limit is on the whole string. What it leaves for the scope's text is less by what the codes
  // take beyond the one character each is in that text, and by the space that a literal after a
  // font size may come to need.
  const string = units.reduce((sum, unit) => sum + unit.char.length, 0);
  const text = pieces.reduce((sum, piece) => sum + (piece === null ? 1 : headerLength(piece.text)), 0);
  const length = LONGEST_HEADER - (string - text) - afterSize;
  const scope = session.scope(where, { limit: { length, reason: LENGTH_REASON, measure: headerLength } });
  for (const piece of pieces) {
    if (piece === null) scope.boundary();
    else scope.text(piece);
  }
  scope.close();
}

/** The characters that the character data at [start, end) stands for, each with its place in the source. */
function unitsOf(src: string, start: number, end: number): Unit[] {
  const units: Unit[] = [];
  let at = start;
  while (at < end) {
    let char = src[at];
    let next = at + 1;
    if (char === '&') {
      REFERENCE.lastIndex = at;
      if (REFERENCE.test(src)) {
        next = REFERENCE.lastIndex;
        char = decodeEntities(src.slice(at, next));
      }
    } else if (char === '\r') {
      // A parser reports CR LF, and a lone CR, as one line feed (XML 1.0 §2.11).
      char = '\n';
      if (src[next] === '\n') next += 1;
    } else if (char === '_') {
      XSTRING_CODE.lastIndex = at;
      const code = XSTRING_CODE.exec(src);
      if (code !== null) {
        next = XSTRING_CODE.lastIndex;
        char = String.fromCharCode(Number.parseInt(code[1], 16));
      }
    } else {
      SURROGATE_PAIR.lastIndex = at;
      if (SURROGATE_PAIR.test(src)) {
        next = at + 2;
        char = src.slice(at, next);
      }
    }
    units.push({ char, start: at, end: next });
    at = next;
  }
  return units;
}

/**
 * Splits a header string into its literal stretches, as slots, and its codes, as null. `afterSize`
 * counts the stretches that directly follow a font size code.
 */
function piecesOf(units: readonly Unit[]): { pieces: (TextSlot | null)[]; afterSize: number } {
  const pieces: (TextSlot | null)[] = [];
  let afterSize = 0;
  let literal = -1;
  let literalFollowsSize = false;
  let lastCodeWasSize = false;
  const endLiteral = (to: number): void => {
    if (literal >= 0) {
      pieces.push(literalSlot(units, literal, to, literalFollowsSize));
      if (literalFollowsSize) afterSize += 1;
    }
    literal = -1;
  };
  let at = 0;
  while (at < units.length) {
    const ampersand = units[at].char === '&';
    const doubled = ampersand && charAt(units, at + 1) === '&';
    if (ampersand && !doubled) {
      endLiteral(at);
      pieces.push(null);
      lastCodeWasSize = DIGIT.test(charAt(units, at + 1));
      at = codeEnd(units, at);
    } else {
      if (literal < 0) {
        literal = at;
        literalFollowsSize = lastCodeWasSize;
      }
      at += doubled ? 2 : 1;
    }
  }
  endLiteral(units.length);
  return { pieces, afterSize };
}

function literalSlot(units: readonly Unit[], from: number, to: number, followsSize: boolean): TextSlot {
  let text = '';
  for (let at = from; at < to; at++) {
    text += units[at].char;
    // In literal text an ampersand is always the first of a pair.
    if (units[at].char === '&') at += 1;
  }
  return {
    start: units[from].start,
    end: units[to - 1].end,
    text,
    encode: (changed) => {
      // Digits right after a font size would be read as part of the size; Excel separates them with a space.
      const separator = followsSize && DIGIT.test(changed.charAt(0)) ? ' ' : '';
      return separator + encodeXstring(changed.replaceAll('&', '&&'));
    },
  };
}

/** Index just past the code that begins with the `&` at `at`. */
function codeEnd(units: readonly Unit[], at: number): number {
  const char = charAt(units, at + 1);
  if (char === '"') {
    let quote = at + 2;
    while (quote < units.length && units[quote].char !== '"') quote += 1;
    return Math.min(quote + 1, units.length);
  }
  if (DIGIT.test(char)) return digitsEnd(units, at + 2);
  const code = char.toUpperCase();
  if (code === 'K') {
    let colour = '';
    for (let index = at + 2; index < at + 8; index++) colour += charAt(units, index);
    return COLOUR.test(colour) ? at + 8 : at + 2;
  }
  // &P+1 and &P-1 print the page number plus or minus a number.
  const sign = charAt(units, at + 2);
  if (code === 'P' && (sign === '+' || sign === '-') && DIGIT.test(charAt(units, at + 3))) {
    return digitsEnd(units, at + 4);
  }
  return Math.min(at + 2, units.length);
}

function digitsEnd(units: readonly Unit[], from: number): number {
  let end = from;
  while (end < units.length && DIGIT.test(units[end].char)) end += 1;
  return end;
}

/** What a stretch of literal text measures in the header string, which writes an ampersand twice. */
function headerLength(text: string): number {
  return text.length + text.split('&').length - 1;
}

function charAt(units: readonly Unit[], index: number): string {
  return index < units.length ? units[index].char : '';
}
