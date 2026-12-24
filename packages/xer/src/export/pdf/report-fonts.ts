import * as fontkit from 'fontkit/core';
import type { Font, Subset } from 'fontkit/core';
import { TTFFont } from 'fontkit/formats/TTFFont';
import { ArabicShaper } from 'fontkit/shapers/ArabicShaper';
import { HangulShaper } from 'fontkit/shapers/HangulShaper';
import { HebrewShaper } from 'fontkit/shapers/HebrewShaper';
import { IndicShaper } from 'fontkit/shapers/IndicShaper';
import { MyanmarShaper } from 'fontkit/shapers/MyanmarShaper';
import { ThaiShaper } from 'fontkit/shapers/ThaiShaper';
import { UniversalShaper } from 'fontkit/shapers/UniversalShaper';
import { PDFString, type PDFContext, type PDFRef } from 'pdf-lib';
import { XerExportError } from '../errors';
import { pdfNumber, utf16Hex } from './pdf-syntax';
import { isRightToLeft, type FontCoverage, type TextRun } from './text-runs';

// Only what is registered ends up in a bundle: the reader of TrueType and OpenType files, and
// the shapers of the scripts whose letters join, reorder or stack. WOFF and WOFF2 are left out;
// a WOFF2 file could not be subset anyway.
fontkit.registerFormat(TTFFont);
for (const shaper of [ArabicShaper, HangulShaper, HebrewShaper, IndicShaper, MyanmarShaper, ThaiShaper, UniversalShaper]) {
  fontkit.registerShaper(shaper);
}

/** A font file opened to see what it holds, before any PDF is made with it. */
export interface FontFile {
  font: Font;
  /** PostScript (CFF) outlines rather than TrueType ones; the two are embedded differently. */
  cff: boolean;
}

const SPACE = 0x20;
/** The first four bytes of an OpenType file with PostScript outlines: "OTTO". */
const CFF_SIGNATURE = 0x4f54544f;
/** A ToUnicode map lists at most this many characters in one block (Adobe Technical Note 5014). */
const CMAP_BLOCK = 100;

/**
 * Opens a font file: a TrueType or OpenType font (.ttf or .otf), not a collection and not a
 * WOFF or WOFF2 file. A subset is made on trial, so that a font that cannot be subset is
 * refused here and not when the PDF is nearly done.
 *
 * @throws XerExportError with code 'bad-font'.
 */
export function openFont(bytes: Uint8Array): FontFile {
  try {
    const font = fontkit.create(bytes);
    if (font === null || font.type !== 'TTF') throw new Error('Not a single font');
    const trial = font.createSubset();
    trial.includeGlyph(font.glyphForCodePoint(SPACE));
    trial.encode();
    const signature = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
    return { font, cff: signature === CFF_SIGNATURE };
  } catch (cause) {
    throw new XerExportError('bad-font', 'A font is not a TrueType or OpenType file (.ttf or .otf) that can be embedded', {
      cause,
    });
  }
}

/**
 * The name a subset of a font goes by in a PDF: six letters, a plus sign and the font's own name
 * (PDF 32000-1, 9.6.4). The letters follow from `seed` (FNV-1a), so that the subsets of two
 * reports do not share a name when their PDFs are merged.
 */
function subsetName(font: Font, seed: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) hash = Math.imul(hash ^ seed.charCodeAt(i), 0x01000193);
  let rest = hash >>> 0;
  let tag = '';
  for (let i = 0; i < 6; i++) {
    tag += String.fromCharCode(65 + (rest % 26));
    rest = Math.floor(rest / 26);
  }
  return `${tag}+${font.postscriptName ?? 'Font'}`;
}

/** Glyphs ready to be shown. */
export interface Glyphs {
  /** Their width, in ems. */
  width: number;
  /** The operators that show them from the current text position, in a font of `size` points. */
  show(size: number): string;
}

/** One glyph of a shaped run. Measures are in ems. */
interface PlacedGlyph {
  /** The glyph's code in this PDF, as four hexadecimal digits. */
  code: string;
  /** How far the font's own metrics move the pen after the glyph, which is what a PDF reader does. */
  natural: number;
  /** How far the shaping engine wants the pen moved. */
  advance: number;
  /** Where the engine puts the glyph, from the pen. */
  dx: number;
  dy: number;
}

/**
 * The operators for a shaped run. A PDF reader moves the pen by each glyph's own width, so the
 * engine's placement is written out: a number in a TJ array moves the pen left by that many
 * thousandths of an em, and Ts raises what follows. The run is wrapped in a span that carries
 * `copied`, the text a reader takes in place of the glyphs, because the glyphs of joined and
 * reordered letters do not say which letters they are.
 */
function showPlaced(glyphs: readonly PlacedGlyph[], copied: string, size: number): string {
  let out = `/Span <</ActualText <${utf16Hex(copied)}>>> BDC\n`;
  let array = '';
  let rise = 0;
  const flush = (): void => {
    if (array !== '') out += `[${array}] TJ\n`;
    array = '';
  };
  for (const glyph of glyphs) {
    if (glyph.dy !== rise) {
      flush();
      out += `${pdfNumber(glyph.dy * size)} Ts\n`;
      rise = glyph.dy;
    }
    const before = Math.round(-glyph.dx * 1000);
    if (before !== 0) array += `${before} `;
    array += `<${glyph.code}>`;
    const after = Math.round((glyph.natural + glyph.dx - glyph.advance) * 1000);
    if (after !== 0) array += `${after} `;
  }
  flush();
  if (rise !== 0) out += '0 Ts\n';
  return `${out}EMC\n`;
}

/**
 * One font as one PDF uses it: turns runs of text into glyph codes, gathers the glyphs that are
 * drawn into a subset, and writes the subset as a composite (Type 0) font whose character codes
 * are the subset's glyph numbers.
 *
 * pdf-lib's own font embedding is not used. It needs the font engine it was written for, whose
 * Indic shapers do not run and whose subsets of PostScript outlines PDF readers reject, and it
 * drops the positions the engine gives glyphs, without which the dots of Arabic letters and the
 * marks of Indic and Thai text land in the wrong place.
 */
export class ReportFont implements FontCoverage {
  /** Height of capital letters, in ems. */
  readonly capHeight: number;
  private readonly context: PDFContext;
  private readonly file: FontFile;
  private readonly subset: Subset;
  private reference: PDFRef | undefined;
  /** Advance width of each subset glyph in thousandths of an em; its position is the glyph's code. */
  private readonly widths: number[];
  /** What a reader copies for the glyph with each code, where the glyph says. */
  private readonly unicode: (string | undefined)[] = [];
  private readonly covered = new Map<number, boolean>();
  private readonly plain = new Map<string, { code: string; width: number }>();
  private readonly shaped = new Map<string, PlacedGlyph[]>();

  constructor(context: PDFContext, file: FontFile) {
    this.context = context;
    this.file = file;
    this.subset = file.font.createSubset();
    const { capHeight, unitsPerEm } = file.font;
    this.capHeight = capHeight > 0 ? capHeight / unitsPerEm : 0.7;
    this.widths = [(file.font.getGlyph(0).advanceWidth * 1000) / unitsPerEm];
  }

  /** The font's object in the PDF. It is reserved on first use, so a font nothing is drawn with leaves no trace. */
  get ref(): PDFRef {
    this.reference ??= this.context.nextRef();
    return this.reference;
  }

  /** Whether any page draws with the font, and so whether it has to be written. */
  get used(): boolean {
    return this.reference !== undefined;
  }

  has(codePoint: number): boolean {
    let covered = this.covered.get(codePoint);
    if (covered === undefined) {
      covered = this.file.font.hasGlyphForCodePoint(codePoint);
      this.covered.set(codePoint, covered);
    }
    return covered;
  }

  glyphs(run: TextRun): Glyphs {
    if (run.shaped) {
      try {
        return this.shapedGlyphs(run.text);
      } catch {
        // A run the engine fails on is still drawn, letter by letter as the font maps them.
      }
    }
    return this.plainGlyphs(run.text);
  }

  /**
   * Writes the subset and the font's dictionaries (PDF 32000-1, 9.7). Call once, after the last
   * page is drawn, for a font that is used. `seed` decides the tag in the subset's name.
   */
  write(seed: string): void {
    const { context } = this;
    const { font, cff } = this.file;
    const name = subsetName(font, seed);
    const scale = 1000 / font.unitsPerEm;
    const program = this.subset.encode();
    const fontFile = context.register(
      context.flateStream(program, cff ? { Subtype: 'CIDFontType0C' } : { Length1: program.length }),
    );
    const descriptor = context.register(
      context.obj({
        Type: 'FontDescriptor',
        FontName: name,
        // Symbolic: glyphs are reached by number, not through a Latin encoding. 64 marks an italic.
        Flags: font.italicAngle === 0 ? 4 : 68,
        FontBBox: [font.bbox.minX, font.bbox.minY, font.bbox.maxX, font.bbox.maxY].map((value) => Math.round(value * scale)),
        ItalicAngle: font.italicAngle,
        Ascent: Math.round(font.ascent * scale),
        Descent: Math.round(font.descent * scale),
        CapHeight: Math.round((font.capHeight || font.ascent) * scale),
        // Fonts do not record their stem width; readers use it only to imitate a missing font.
        StemV: 80,
        [cff ? 'FontFile3' : 'FontFile2']: fontFile,
      }),
    );
    const descendant = context.register(
      context.obj({
        Type: 'Font',
        Subtype: cff ? 'CIDFontType0' : 'CIDFontType2',
        BaseFont: name,
        CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Identity'), Supplement: 0 },
        FontDescriptor: descriptor,
        DW: 1000,
        W: [0, this.widths],
        ...(cff ? {} : { CIDToGIDMap: 'Identity' }),
      }),
    );
    const toUnicode = context.register(context.flateStream(this.unicodeMap()));
    context.assign(
      this.ref,
      context.obj({
        Type: 'Font',
        Subtype: 'Type0',
        // Over a CFF font the name also carries the name of the encoding (9.7.6.1).
        BaseFont: cff ? `${name}-Identity-H` : name,
        Encoding: 'Identity-H',
        DescendantFonts: [descendant],
        ToUnicode: toUnicode,
      }),
    );
  }

  /** The code of a glyph in this PDF, which is its number in the subset, as four hexadecimal digits. */
  private codeOf(glyph: { id: number; advanceWidth: number }, copied: string): string {
    const code = this.subset.includeGlyph(glyph.id);
    if (code === this.widths.length) {
      this.widths.push(Math.round((glyph.advanceWidth * 100_000) / this.file.font.unitsPerEm) / 100);
    }
    if (copied !== '') this.unicode[code] ??= copied;
    return code.toString(16).toUpperCase().padStart(4, '0');
  }

  /** Glyphs straight from the font's character map, one character at a time: no layout is needed. */
  private plainGlyphs(text: string): Glyphs {
    let codes = '';
    let width = 0;
    for (const char of text) {
      let glyph = this.plain.get(char);
      if (glyph === undefined) {
        const mapped = this.file.font.glyphForCodePoint(char.codePointAt(0) ?? 0);
        glyph = { code: this.codeOf(mapped, char), width: mapped.advanceWidth / this.file.font.unitsPerEm };
        this.plain.set(char, glyph);
      }
      codes += glyph.code;
      width += glyph.width;
    }
    const operators = `<${codes}> Tj\n`;
    return { width, show: () => operators };
  }

  private shapedGlyphs(text: string): Glyphs {
    const rightToLeft = isRightToLeft(text.codePointAt(0) ?? 0);
    let glyphs = this.shaped.get(text);
    if (glyphs === undefined) {
      const em = this.file.font.unitsPerEm;
      const run = this.file.font.layout(text, undefined, undefined, undefined, rightToLeft ? 'rtl' : 'ltr');
      glyphs = run.glyphs.map((glyph, i) => ({
        code: this.codeOf(glyph, String.fromCodePoint(...glyph.codePoints)),
        natural: glyph.advanceWidth / em,
        advance: run.positions[i].xAdvance / em,
        dx: run.positions[i].xOffset / em,
        dy: run.positions[i].yOffset / em,
      }));
      this.shaped.set(text, glyphs);
    }
    const placed = glyphs;
    // A PDF holds text in the order it is drawn, and readers (poppler, PDFium) put right-to-left
    // text back into reading order themselves; so a run drawn from the right is given last letter first.
    const copied = rightToLeft ? Array.from(text).reverse().join('') : text;
    return {
      width: placed.reduce((width, glyph) => width + glyph.advance, 0),
      show: (size) => showPlaced(placed, copied, size),
    };
  }

  /** The ToUnicode CMap: for a glyph code, the characters a reader gets when copying that glyph. */
  private unicodeMap(): string {
    const entries: string[] = [];
    this.unicode.forEach((chars, code) => {
      if (chars !== undefined) entries.push(`<${code.toString(16).toUpperCase().padStart(4, '0')}> <${utf16Hex(chars).slice(4)}>`);
    });
    const blocks: string[] = [];
    for (let at = 0; at < entries.length; at += CMAP_BLOCK) {
      const block = entries.slice(at, at + CMAP_BLOCK);
      blocks.push(`${block.length} beginbfchar\n${block.join('\n')}\nendbfchar`);
    }
    return [
      '/CIDInit /ProcSet findresource begin',
      '12 dict begin',
      'begincmap',
      '/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def',
      '/CMapName /Adobe-Identity-UCS def',
      '/CMapType 2 def',
      '1 begincodespacerange',
      '<0000> <FFFF>',
      'endcodespacerange',
      ...blocks,
      'endcmap',
      'CMapName currentdict /CMap defineresource pop',
      'end',
      'end',
      '',
    ].join('\n');
  }
}

