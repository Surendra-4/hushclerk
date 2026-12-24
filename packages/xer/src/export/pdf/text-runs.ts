/**
 * Turns a line of text into the runs it is drawn as: which font draws each character, in which
 * order the runs sit from left to right, and which of them the font's shaping engine must lay out.
 *
 * Fonts. Each character is drawn with the first font of the list that has it, as a browser does
 * with a font stack. A character no font has is drawn as a placeholder.
 *
 * Direction. Text in Hebrew, Arabic and the other right-to-left scripts of the Basic Multilingual
 * Plane is ordered by the rules of the Unicode Bidirectional Algorithm (UAX #9) that a name or a
 * title needs: the paragraph takes the direction of its first strong character (P2, P3), numbers
 * keep their digits in order and stay together with the separators inside them (W4, W7), neutral
 * characters take the direction of their surroundings (N1, N2), and the runs are reordered by
 * level (I1, I2, L2) with brackets mirrored (L4). Explicit embeddings and isolates are not
 * interpreted. A line is always drawn from its left edge, whatever its direction.
 */

/** A font as text layout sees it. */
export interface FontCoverage {
  has(codePoint: number): boolean;
}

export interface TextRun {
  /** Position of the run's font in the list of fonts. */
  font: number;
  /** The run's characters in the order they are written. */
  text: string;
  /**
   * Whether the font's shaping engine must lay the run out as a whole, because its letters join,
   * reorder or carry marks. A shaped run of right-to-left letters is reversed by the engine.
   * The other runs are drawn character by character, left to right.
   */
  shaped: boolean;
}

/** What stands in for a character that no font has: the first of these that a font does have. */
const PLACEHOLDERS = ['\ufffd', '\u25a1', '?'];

const ZERO_WIDTH_NON_JOINER = 0x200c;
/** Invisible characters, which fonts need not have. The non-joiner is kept: it ends a run of joined letters. */
const INVISIBLE = /(?!\u200c)\p{Default_Ignorable_Code_Point}/gu;
const WHITE_SPACE = /[\p{Cc}\p{Zs}\p{Zl}\p{Zp}]+/gu;

const LETTER = /\p{L}/u;
const MARK = /\p{M}/u;
const DIGIT = /\p{Nd}/u;
/**
 * A letter or mark outside the scripts that are drawn one character at a time (Latin, Greek,
 * Cyrillic, Armenian, Georgian, Chinese, Japanese and Korean syllables): its shape or place
 * depends on its neighbours.
 */
const NEEDS_SHAPING =
  /(?![\u0020-\u02ff\u0370-\u058f\u10a0-\u10ff\u1e00-\u1fff\u2000-\u2bff\u3000-\u9fff\ua640-\ua69f\ua720-\ua7ff\uac00-\ud7a3\uf900-\ufaff\uff00-\uffef\u{20000}-\u{3ffff}])[\p{L}\p{M}]/u;
/** A single one of these between two digits is part of the number. */
const NUMBER_SEPARATORS = '.,:/-\u066b\u066c';

const MIRRORS = new Map<string, string>();
for (const [open, close] of ['()', '[]', '{}', '<>', '\u00ab\u00bb', '\u2039\u203a']) {
  MIRRORS.set(open, close).set(close, open);
}

type Kind = 'L' | 'R' | 'number' | 'neutral';

interface Piece {
  font: number;
  kind: Kind;
  text: string;
  /** Embedding level: drawn left to right when even, right to left when odd. */
  level: number;
  /** A non-joiner came before the piece, so it must not be joined to the one before. */
  apart: boolean;
}

/** Hebrew, Arabic, Syriac, Thaana, N'Ko, Samaritan and Mandaic, with their presentation forms. */
export function isRightToLeft(codePoint: number): boolean {
  return (
    (codePoint >= 0x0590 && codePoint <= 0x08ff) ||
    (codePoint >= 0xfb1d && codePoint <= 0xfdff) ||
    (codePoint >= 0xfe70 && codePoint <= 0xfeff)
  );
}

function kindOf(char: string, codePoint: number): Kind | 'mark' {
  if (codePoint < 0x80) {
    if (codePoint >= 0x30 && codePoint <= 0x39) return 'number';
    const lower = codePoint | 0x20;
    return lower >= 0x61 && lower <= 0x7a ? 'L' : 'neutral';
  }
  if (MARK.test(char)) return 'mark';
  if (DIGIT.test(char)) return 'number';
  if (!LETTER.test(char)) return 'neutral';
  return isRightToLeft(codePoint) ? 'R' : 'L';
}

/**
 * Text as it is printed: composed characters (NFC), invisible characters taken out, every
 * stretch of white space and control characters turned into one space, and no space at either end.
 */
export function cleanText(text: string): string {
  return text.normalize('NFC').replace(INVISIBLE, '').replace(WHITE_SPACE, ' ').trim();
}

/** The fonts of a line, most preferred first, and what is drawn for a character none of them has. */
export interface FontStack {
  fonts: readonly FontCoverage[];
  placeholder: { font: number; text: string } | null;
}

export function createFontStack(fonts: readonly FontCoverage[]): FontStack {
  for (const text of PLACEHOLDERS) {
    const font = fonts.findIndex((candidate) => candidate.has(text.codePointAt(0) ?? 0));
    if (font >= 0) return { fonts, placeholder: { font, text } };
  }
  return { fonts, placeholder: null };
}

/** Cuts cleaned text into pieces of one font and one kind, in the order it is written. */
function pieces(text: string, stack: FontStack): Piece[] {
  const { fonts, placeholder } = stack;
  const chars = Array.from(text);
  const result: Piece[] = [];
  let previousKind: Kind = 'neutral';
  let previousFont = -1;
  let apart = false;
  for (let i = 0; i < chars.length; i++) {
    let char = chars[i];
    const codePoint = char.codePointAt(0) ?? 0;
    if (codePoint === ZERO_WIDTH_NON_JOINER) {
      apart = true;
      continue;
    }
    let kind = kindOf(char, codePoint);
    let font = -1;
    if (kind === 'mark') {
      // A mark belongs to the letter before it, and to that letter's font if the font has it.
      kind = previousKind;
      if (previousFont >= 0 && fonts[previousFont].has(codePoint)) font = previousFont;
    } else if (
      kind === 'neutral' &&
      previousKind === 'number' &&
      NUMBER_SEPARATORS.includes(char) &&
      i + 1 < chars.length &&
      kindOf(chars[i + 1], chars[i + 1].codePointAt(0) ?? 0) === 'number'
    ) {
      kind = 'number';
    }
    if (font < 0) font = fonts.findIndex((candidate) => candidate.has(codePoint));
    if (font < 0) {
      if (placeholder === null) continue;
      font = placeholder.font;
      char = placeholder.text;
    }
    const last = result[result.length - 1];
    if (!apart && last !== undefined && last.font === font && last.kind === kind) last.text += char;
    else result.push({ font, kind, text: char, level: 0, apart });
    apart = false;
    previousKind = kind;
    previousFont = font;
  }
  return result;
}

/** Gives every piece its embedding level, for a line that has right-to-left letters. */
function resolveLevels(line: Piece[]): void {
  const firstStrong = line.find((piece) => piece.kind === 'L' || piece.kind === 'R');
  const base: 'L' | 'R' = firstStrong?.kind === 'R' ? 'R' : 'L';
  const leftLevel = base === 'L' ? 0 : 2;

  // The side each piece takes when the neutrals next to it are resolved; a number that follows
  // right-to-left text counts as right-to-left there, though its digits run left to right.
  const sides: ('L' | 'R' | null)[] = [];
  let lastStrong: 'L' | 'R' = base;
  for (const piece of line) {
    if (piece.kind === 'L' || piece.kind === 'R') {
      lastStrong = piece.kind;
      piece.level = piece.kind === 'L' ? leftLevel : 1;
      sides.push(piece.kind);
    } else if (piece.kind === 'number') {
      piece.level = lastStrong === 'L' ? leftLevel : 2;
      sides.push(lastStrong);
    } else {
      sides.push(null);
    }
  }
  for (let i = 0; i < line.length; i++) {
    if (sides[i] !== null) continue;
    let end = i;
    while (end < line.length && sides[end] === null) end++;
    const before = i > 0 ? sides[i - 1] : base;
    const after = end < line.length ? sides[end] : base;
    const side = before === after ? before : base;
    for (let at = i; at < end; at++) line[at].level = side === 'L' ? leftLevel : 1;
    i = end - 1;
  }
}

/** Puts the pieces in the order they are drawn, left to right: every stretch at a level or above is reversed, highest level first. */
function visualOrder(line: Piece[]): Piece[] {
  const ordered = [...line];
  const highest = ordered.reduce((level, piece) => Math.max(level, piece.level), 0);
  for (let level = highest; level >= 1; level--) {
    for (let start = 0; start < ordered.length; start++) {
      if (ordered[start].level < level) continue;
      let end = start;
      while (end < ordered.length && ordered[end].level >= level) end++;
      ordered.splice(start, end - start, ...ordered.slice(start, end).reverse());
      start = end;
    }
  }
  return ordered;
}

/**
 * The runs of a line of cleaned text, in the order they are drawn from left to right.
 * A character that neither a font nor a placeholder covers is left out.
 */
export function textRuns(text: string, stack: FontStack): TextRun[] {
  let line = pieces(text, stack);
  if (line.some((piece) => piece.kind === 'R')) {
    resolveLevels(line);
    line = visualOrder(line);
    for (const piece of line) {
      // Right-to-left letters are reversed by the shaping engine; what else sits in a
      // right-to-left stretch (spaces, punctuation, placeholders) is reversed here.
      if (piece.level % 2 === 1 && !NEEDS_SHAPING.test(piece.text)) {
        piece.text = Array.from(piece.text, (char) => MIRRORS.get(char) ?? char)
          .reverse()
          .join('');
        piece.kind = 'neutral';
      }
    }
  }

  const runs: TextRun[] = [];
  let lastJoins = false;
  for (const piece of line) {
    // Pieces drawn left to right in one font make one run; right-to-left letters stay on their own.
    const joins = piece.kind !== 'R';
    const last = runs[runs.length - 1];
    if (last !== undefined && last.font === piece.font && lastJoins && joins && !piece.apart) last.text += piece.text;
    else runs.push({ font: piece.font, text: piece.text, shaped: false });
    lastJoins = joins;
  }
  for (const run of runs) run.shaped = NEEDS_SHAPING.test(run.text);
  return runs;
}
