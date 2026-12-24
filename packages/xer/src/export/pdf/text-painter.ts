import type { Glyphs, ReportFont } from './report-fonts';
import { cleanText, createFontStack, textRuns, type FontStack, type TextRun } from './text-runs';

export type TextStyle = 'regular' | 'bold';

/** A line of text laid out: its parts from left to right, and its width in ems. */
export interface TextLine {
  parts: { font: ReportFont; glyphs: Glyphs }[];
  width: number;
}

const PLAIN_ASCII = /^[\x20-\x7e]*$/;
/** Lines up to this length are remembered: dates and numbers repeat on every row, names do not. */
const REMEMBERED_LENGTH = 16;

interface StyleFonts {
  fonts: readonly ReportFont[];
  stack: FontStack;
  /** The first font has every printable ASCII character, so plain ASCII text is one run of it. */
  ascii: boolean;
  remembered: Map<string, TextLine>;
}

function styleFonts(fonts: readonly ReportFont[]): StyleFonts {
  let ascii = true;
  for (let codePoint = 0x20; codePoint <= 0x7e; codePoint++) ascii &&= fonts[0].has(codePoint);
  return { fonts, stack: createFontStack(fonts), ascii, remembered: new Map() };
}

function lay(text: string, fonts: StyleFonts): TextLine {
  const runs: TextRun[] =
    fonts.ascii && PLAIN_ASCII.test(text) ? [{ font: 0, text, shaped: false }] : textRuns(text, fonts.stack);
  const line: TextLine = { parts: [], width: 0 };
  for (const run of runs) {
    const font = fonts.fonts[run.font];
    const glyphs = font.glyphs(run);
    line.parts.push({ font, glyphs });
    line.width += glyphs.width;
  }
  return line;
}

/** Lays out the lines of a report in its fonts, and cuts them to the width they have. */
export class TextPainter {
  private readonly styles: Record<TextStyle, StyleFonts>;
  private readonly ellipsis: string;

  /** Each list is a font and the fonts that stand in for the characters it lacks, most preferred first. */
  constructor(regular: readonly ReportFont[], bold: readonly ReportFont[]) {
    this.styles = { regular: styleFonts(regular), bold: styleFonts(bold) };
    this.ellipsis = regular[0].has(0x2026) ? '\u2026' : '...';
  }

  /** The whole of `text`, cleaned as `cleanText` describes. */
  line(text: string, style: TextStyle): TextLine {
    const clean = cleanText(text);
    const fonts = this.styles[style];
    if (clean.length > REMEMBERED_LENGTH) return lay(clean, fonts);
    let line = fonts.remembered.get(clean);
    if (line === undefined) {
      line = lay(clean, fonts);
      fonts.remembered.set(clean, line);
    }
    return line;
  }

  /**
   * `text` in at most `width` points at `size`: whole when it fits, otherwise its beginning
   * followed by an ellipsis.
   */
  fitted(text: string, style: TextStyle, size: number, width: number): TextLine {
    const whole = this.line(text, style);
    if (whole.width * size <= width) return whole;
    const fonts = this.styles[style];
    const chars = Array.from(cleanText(text));
    let best = lay(this.ellipsis, fonts);
    let low = 1;
    let high = chars.length - 1;
    while (low <= high) {
      const kept = (low + high) >> 1;
      const candidate = lay(chars.slice(0, kept).join('').trimEnd() + this.ellipsis, fonts);
      if (candidate.width * size <= width) {
        best = candidate;
        low = kept + 1;
      } else {
        high = kept - 1;
      }
    }
    return best;
  }
}
