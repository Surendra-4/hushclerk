import { truncate } from './truncate';

/** Excel's limit on the characters in one cell. */
const MAX_CELL_LENGTH = 32_767;

/**
 * What XML 1.0 has no way to carry: control characters, unpaired surrogates and the two
 * non-characters. With the `u` flag the surrogate range matches unpaired surrogates only.
 */
const UNCARRIABLE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/gu;
const CR_LINE_END = /\r\n?/g;

/**
 * Cell text may spell a character as _xHHHH_ (the ST_Xstring type of ECMA-376 Part 1), so text
 * that merely looks like such an escape has to have its first underscore escaped as _x005F_. The
 * lookahead leaves the closing underscore free to open the next lookalike, as in "_x0041_x0042_".
 */
const ESCAPE_LOOKALIKE = /_(?=x[0-9A-Fa-f]{4}_)/g;
const ESCAPE = /_x([0-9A-Fa-f]{4})_/g;

/**
 * Text as a cell can hold it, at most 32,767 characters of it. Excel breaks lines inside a cell
 * at LF alone, and a CR that reaches the file shows up as a stray "_x000D_" in other programs,
 * so CRLF and CR become LF.
 *
 * This runs before the text is measured and escaped, not as part of escaping it: taking a
 * character out can bring white space to the edge or leave an _xHHHH_ lookalike behind.
 */
export function cleanCellText(text: string): string {
  let clean = text.replace(UNCARRIABLE, '');
  if (clean.includes('\r')) clean = clean.replace(CR_LINE_END, '\n');
  return truncate(clean, MAX_CELL_LENGTH);
}

/** Protects literal text that Excel would otherwise decode as an _xHHHH_ escape. */
export function escapeLookalikes(text: string): string {
  return text.includes('_x') ? text.replace(ESCAPE_LOOKALIKE, '_x005F_') : text;
}

/** Resolves the _xHHHH_ escapes of text read from a workbook. */
export function decodeEscapes(text: string): string {
  if (!text.includes('_x')) return text;
  return text.replace(ESCAPE, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
}
