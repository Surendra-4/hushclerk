import { bidiLevels, mirrored, visualOrder } from './bidi';
import { EmbeddedFont } from './embedded-font';
import type { FontFace } from './font-face';
import type { Cluster } from './shaping';

export interface TextStyle {
  /** Font size in points. */
  size: number;
  /** Distance from one baseline to the next, in points. */
  lineHeight: number;
  /** Fill colour: 0 is black, 1 is white. */
  gray: number;
  bold: boolean;
}

/** A stretch of a line drawn with one font: its clusters from left to right. */
interface TextRun {
  font: EmbeddedFont;
  clusters: Cluster[];
}

/** One line of a paragraph: its runs from left to right as drawn. */
export interface TextLine {
  runs: TextRun[];
  /** In points. */
  width: number;
  /** The paragraph runs right to left, so the line is set against the right edge. */
  rtl: boolean;
}

const SPACE = ' ';
const ZERO_WIDTH_NON_JOINER = 0x200c;
const ZERO_WIDTH_JOINER = 0x200d;
const MARK = /^\p{M}$/u;

/**
 * Shown for a character that no font has: the first of these that some font does have. A font
 * without even a question mark leaves a space, which every font draws as nothing at worst.
 */
const PLACEHOLDERS = [0xfffd, 0x25a1, 0x3f, 0x20];

const TAB = /\t/g;
const SPACE_LIKE = /[\u00a0\u1680\u2000-\u200a\u202f\u205f]/g;
/**
 * Characters that are never drawn: controls, soft hyphens, direction marks (the bidi rules here
 * do not interpret them), and variation selectors. The two joiners stay: shapers need them.
 */
const NEVER_DRAWN = new RegExp(
  '[\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u034f\\u061c\\u180b-\\u180e\\u200b\\u200e\\u200f\\u202a-\\u202e' +
    '\\u2060-\\u206f\\ufe00-\\ufe0f\\ufeff\\ufff9-\\ufffb\\u{e0000}-\\u{e0fff}]',
  'gu',
);

/** Closing punctuation and small kana that may not start a line, and opening punctuation that may not end one. */
const NO_LINE_START = new Set(Array.from('、。，．：；！？）」』】〕〉》〗〙〟’”ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮー々'));
const NO_LINE_END = new Set(Array.from('（「『【〔〈《〖〘〝‘“'));

function inRange(codePoint: number, first: number, last: number): boolean {
  return codePoint >= first && codePoint <= last;
}

/** Scripts written without spaces between words, where a line may break between any two characters. */
function breaksAnywhere(char: string): boolean {
  const codePoint = char.codePointAt(0) ?? 0;
  return (
    inRange(codePoint, 0x2e80, 0x9fff) ||
    inRange(codePoint, 0xac00, 0xd7af) ||
    inRange(codePoint, 0xf900, 0xfaff) ||
    inRange(codePoint, 0xff00, 0xffef) ||
    inRange(codePoint, 0x20000, 0x3ffff)
  );
}

function isJoiner(char: string): boolean {
  const codePoint = char.codePointAt(0);
  return codePoint === ZERO_WIDTH_JOINER || codePoint === ZERO_WIDTH_NON_JOINER;
}

/** Text as it is laid out: composed characters, tabs and odd spaces as plain spaces, nothing invisible. */
function drawable(text: string): string {
  return text.normalize('NFC').replace(TAB, '    ').replace(SPACE_LIKE, SPACE).replace(NEVER_DRAWN, '');
}

/**
 * The fonts a renderer was given, in order of preference, and the choice of font for each
 * character. The choices are remembered across documents.
 */
export class FontStack {
  /** The regular fonts in order of preference, then the bold ones in theirs. */
  readonly faces: readonly FontFace[];
  /** The character drawn in place of one that no font has. */
  readonly placeholder: string;
  /** Index into `faces` of the font the placeholder is drawn with. */
  readonly placeholderFace: number;
  /** Indexes into `faces` in the order they are tried: for regular text, and for bold text. */
  private readonly regularOrder: number[];
  private readonly boldOrder: number[];
  private readonly choices = new Map<number, number>();

  constructor(regular: readonly FontFace[], bold: readonly FontFace[]) {
    this.faces = [...regular, ...bold];
    this.regularOrder = regular.map((_, index) => index);
    this.boldOrder = [...bold.map((_, index) => regular.length + index), ...this.regularOrder];
    const stand = PLACEHOLDERS.find((codePoint) => this.indexFor(codePoint, false) >= 0) ?? PLACEHOLDERS[0];
    this.placeholder = String.fromCodePoint(stand);
    this.placeholderFace = Math.max(0, this.indexFor(stand, false));
  }

  /**
   * Index into `faces` of the font that draws `codePoint`: the first that has it, with the bold
   * fonts tried before the regular ones for bold text; -1 when no font has it.
   */
  indexFor(codePoint: number, bold: boolean): number {
    const key = codePoint * 2 + (bold ? 1 : 0);
    let index = this.choices.get(key);
    if (index === undefined) {
      const order = bold ? this.boldOrder : this.regularOrder;
      index = order.find((face) => this.faces[face].kit.hasGlyphForCodePoint(codePoint)) ?? -1;
      this.choices.set(key, index);
    }
    return index;
  }
}

/** A cluster in its paragraph: which characters it covers, and how it is drawn. */
interface Unit {
  start: number;
  end: number;
  font: number;
  /** Embedding level: odd runs right to left. */
  level: number;
  cluster: Cluster;
}

/**
 * Turns paragraphs of text into lines of runs for one document: picks a font for every
 * character, resolves text direction, shapes each stretch once, and breaks lines at word
 * boundaries (anywhere, in scripts without spaces), splitting a word that is wider than the line.
 */
export class Typesetter {
  private readonly stack: FontStack;
  private readonly fonts: EmbeddedFont[];

  constructor(stack: FontStack) {
    this.stack = stack;
    this.fonts = stack.faces.map((face, index) => new EmbeddedFont(face, index));
  }

  /** The fonts that were drawn with, which are the ones the document has to contain. */
  usedFonts(): EmbeddedFont[] {
    return this.fonts.filter((font) => font.used);
  }

  /**
   * Breaks one paragraph (no line breaks inside) into lines at most `maxWidth` points wide. With
   * `base` 'auto' a paragraph that starts in a right-to-left script runs right to left. An empty
   * paragraph gives one empty line.
   */
  wrap(text: string, style: TextStyle, maxWidth: number, base: 'auto' | 'ltr'): TextLine[] {
    const chars = Array.from(drawable(text));
    const { units, rtl } = this.shape(chars, style.bold, base);
    const widthOf = (unit: Unit): number => (unit.cluster.width * style.size) / 1000;
    const isSpace = (unit: Unit): boolean => unit.cluster.text === SPACE;
    const breaksBefore = (index: number): boolean => {
      const [before, after] = [units[index - 1], units[index]];
      if (isSpace(before) !== isSpace(after)) return true;
      const [last, first] = [chars[after.start - 1], chars[after.start]];
      return (breaksAnywhere(last) || breaksAnywhere(first)) && !NO_LINE_START.has(first) && !NO_LINE_END.has(last);
    };

    const lines: TextLine[] = [];
    // The line being filled holds units [lineStart, lineEnd); spaces after them wait in `gap`.
    let lineStart = -1;
    let lineEnd = 0;
    let width = 0;
    let gap = 0;
    const place = (start: number, end: number, atomWidth: number): void => {
      if (lineStart >= 0 && width + gap + atomWidth > maxWidth) {
        lines.push(this.line(units.slice(lineStart, lineEnd), width, rtl));
        lineStart = -1;
      }
      if (lineStart < 0) {
        lineStart = start;
        width = atomWidth;
      } else {
        width += gap + atomWidth;
      }
      lineEnd = end;
      gap = 0;
    };

    for (let start = 0; start < units.length; ) {
      let end = start + 1;
      let atomWidth = widthOf(units[start]);
      while (end < units.length && !breaksBefore(end)) atomWidth += widthOf(units[end++]);
      if (isSpace(units[start])) {
        // Spaces count once a word follows them on the same line. A paragraph keeps the spaces it
        // starts with, which is how plain-text mail indents; a line made by wrapping drops them.
        if (lineStart >= 0) gap += atomWidth;
        else if (lines.length === 0) place(start, end, atomWidth);
      } else if (atomWidth <= maxWidth) {
        place(start, end, atomWidth);
      } else {
        // A word wider than a whole line is cut between clusters, wherever the line is full.
        for (let unit = start; unit < end; unit++) place(unit, unit + 1, widthOf(units[unit]));
      }
      start = end;
    }
    if (lineStart >= 0) lines.push(this.line(units.slice(lineStart, lineEnd), width, rtl));
    return lines.length > 0 ? lines : [{ runs: [], width: 0, rtl }];
  }

  /** Picks fonts and directions for a paragraph's characters and shapes each uniform stretch once. */
  private shape(chars: string[], bold: boolean, base: 'auto' | 'ltr'): { units: Unit[]; rtl: boolean } {
    const codePoints = chars.map((char) => char.codePointAt(0) ?? 0);
    // Direction is settled on the real characters, before any is swapped for a placeholder.
    const bidi = bidiLevels(chars.join(''), codePoints, base);
    const fonts: number[] = [];
    for (let i = 0; i < chars.length; i++) {
      const previous = i > 0 ? fonts[i - 1] : 0;
      const joins = isJoiner(chars[i]) || MARK.test(chars[i]);
      // A mark is drawn with the font of the letter it sits on whenever that font has it.
      if (i > 0 && joins && this.fonts[previous].has(codePoints[i])) {
        fonts.push(previous);
        continue;
      }
      let index = this.stack.indexFor(codePoints[i], bold);
      if (index < 0 && isJoiner(chars[i])) {
        // Shapers act on a joiner and then hide it, so it needs no glyph of its own.
        index = previous;
      } else if (index < 0) {
        index = this.stack.placeholderFace;
        chars[i] = this.stack.placeholder;
      }
      fonts.push(index);
    }

    const units: Unit[] = [];
    for (let start = 0; start < chars.length; ) {
      const font = fonts[start];
      const level = bidi === null ? 0 : bidi.levels[start];
      let end = start + 1;
      while (end < chars.length && fonts[end] === font && (bidi === null ? 0 : bidi.levels[end]) === level) end++;
      const rtl = level % 2 === 1;
      const stretch = chars.slice(start, end);
      const shown = rtl ? stretch.map((char) => String.fromCodePoint(mirrored(char.codePointAt(0) ?? 0))) : stretch;
      const clusters = this.fonts[font].shape(shown, rtl);
      // The shaper gives right-to-left clusters as drawn, last character first.
      let at = start;
      for (const shaped of rtl ? clusters.toReversed() : clusters) {
        const next = at + shaped.length;
        // A mirrored bracket is drawn as its counterpart, but stands for the character that was written.
        const written = rtl ? chars.slice(at, next).join('') : shaped.text;
        const cluster = written === shaped.text ? shaped : { ...shaped, text: written, single: false };
        units.push({ start: at, end: next, font, level, cluster });
        at = next;
      }
      start = end;
    }
    return { units, rtl: bidi?.rtl ?? false };
  }

  /** Puts a line's units into drawing order and groups them into runs of one font. */
  private line(units: readonly Unit[], width: number, rtl: boolean): TextLine {
    const stretches: { font: number; level: number; units: Unit[] }[] = [];
    for (const unit of units) {
      const last = stretches[stretches.length - 1];
      if (last !== undefined && last.font === unit.font && last.level === unit.level) last.units.push(unit);
      else stretches.push({ font: unit.font, level: unit.level, units: [unit] });
    }
    const runs = visualOrder(stretches).map((stretch) => {
      const ordered = stretch.level % 2 === 1 ? stretch.units.toReversed() : stretch.units;
      return { font: this.fonts[stretch.font], clusters: ordered.map((unit) => unit.cluster) };
    });
    return { runs, width, rtl };
  }
}
