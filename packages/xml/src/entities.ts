import type { DecodeEntities } from './api';

const TAB = 9;
const LF = 10;
const CR = 13;
const AMP = 38;
const SEMICOLON = 59;
const LOWER_X = 120;

// What kind of source is being decoded, which decides what happens to its white space.
const REFERENCES_ONLY = 0;
const CHARACTER_DATA = 1;
const CDATA = 2;
const ATTRIBUTE = 3;
type Mode = typeof REFERENCES_ONLY | typeof CHARACTER_DATA | typeof CDATA | typeof ATTRIBUTE;

/**
 * The text a character reference stands for, given the offset just past its `&#`; undefined when
 * it is not a complete reference to a Unicode code point.
 */
function characterReference(s: string, at: number): string | undefined {
  const hex = s.charCodeAt(at) === LOWER_X;
  const first = hex ? at + 1 : at;
  let code = 0;
  let i = first;
  for (; ; i++) {
    const c = s.charCodeAt(i);
    let digit: number;
    if (c >= 48 && c <= 57) digit = c - 48; // 0-9
    else if (hex && c >= 97 && c <= 102) digit = c - 87; // a-f
    else if (hex && c >= 65 && c <= 70) digit = c - 55; // A-F
    else break;
    code = code * (hex ? 16 : 10) + digit;
    if (code > 0x10ffff) return undefined;
  }
  return i > first && s.charCodeAt(i) === SEMICOLON ? String.fromCodePoint(code) : undefined;
}

/** The text the reference at the `&` at `amp` stands for; undefined when it is not one we resolve. */
function reference(s: string, amp: number): string | undefined {
  if (s.startsWith('lt;', amp + 1)) return '<';
  if (s.startsWith('gt;', amp + 1)) return '>';
  if (s.startsWith('amp;', amp + 1)) return '&';
  if (s.startsWith('quot;', amp + 1)) return '"';
  if (s.startsWith('apos;', amp + 1)) return "'";
  if (s.startsWith('#', amp + 1)) return characterReference(s, amp + 2);
  return undefined;
}

function decode(s: string, start: number, end: number, mode: Mode): string {
  let out = '';
  let last = start;
  for (let i = start; i < end; i++) {
    const c = s.charCodeAt(i);
    if (c > AMP) continue;
    let replacement: string | undefined;
    let next = i + 1;
    if (c === AMP) {
      if (mode === CDATA) continue;
      replacement = reference(s, i);
      if (replacement === undefined) continue;
      next = s.indexOf(';', i) + 1;
    } else if (c === CR) {
      if (mode === REFERENCES_ONLY) continue;
      replacement = mode === ATTRIBUTE ? ' ' : '\n';
      if (next < end && s.charCodeAt(next) === LF) next++;
    } else if (mode === ATTRIBUTE && (c === LF || c === TAB)) {
      replacement = ' ';
    } else {
      continue;
    }
    out += s.slice(last, i) + replacement;
    last = next;
    i = next - 1;
  }
  return last === start ? s.slice(start, end) : out + s.slice(last, end);
}

/**
 * Resolves `&lt;`, `&gt;`, `&amp;`, `&quot;`, `&apos;` and decimal or hexadecimal character
 * references up to U+10FFFF. Everything else, including a reference to an entity a DTD would
 * define and a stray `&`, is left exactly as written.
 */
export const decodeEntities: DecodeEntities = (raw) =>
  raw.indexOf('&') < 0 ? raw : decode(raw, 0, raw.length, REFERENCES_ONLY);

/**
 * Character data as a parser reports it: references resolved, and CR LF or a lone CR turned into
 * LF (XML 1.0 §2.11). A carriage return written as `&#13;` stays one.
 */
export function decodeCharacterData(src: string, start: number, end: number): string {
  return decode(src, start, end, CHARACTER_DATA);
}

/** The content of a CDATA section as a parser reports it: line ends normalised, nothing else touched. */
export function decodeCdata(src: string, start: number, end: number): string {
  return decode(src, start, end, CDATA);
}

/**
 * An attribute value as a parser reports it: references resolved, and each literal tab, line feed
 * or carriage return turned into a space, CR LF into one (XML 1.0 §3.3.3).
 */
export function decodeAttribute(src: string, start: number, end: number): string {
  return decode(src, start, end, ATTRIBUTE);
}
