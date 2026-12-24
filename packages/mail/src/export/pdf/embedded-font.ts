import type { Subset } from 'fontkit/core';
import type { FontFace } from './font-face';
import { num, pdfName, ref, textString, utf16Hex, type PdfWriter } from './pdf-writer';
import { shapeText, type Cluster, type ShapedGlyph } from './shaping';

const ascii = new TextEncoder();

/** A ToUnicode map lists at most this many characters in one block (Adobe Technical Note 5014). */
const BFCHAR_BLOCK = 100;

function hex4(code: number): string {
  return code.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * One font as one PDF uses it: collects the glyphs that are drawn into a subset, and writes the
 * subset as a composite (Type 0) font whose character codes are the subset's glyph numbers.
 */
export class EmbeddedFont {
  /** Name of the font in page resources. */
  readonly resource: string;
  private readonly face: FontFace;
  private readonly subset: Subset;
  /** Advance width of each subset glyph, in thousandths of the font size. */
  private readonly widths: number[];
  /** The characters each subset glyph stands for, taken from the first time it was drawn alone. */
  private readonly unicode: string[] = [];
  /** FNV-1a over the glyphs in the subset; names the subset. */
  private hash = 0x811c9dc5;

  constructor(face: FontFace, index: number) {
    this.face = face;
    this.resource = `F${index + 1}`;
    this.subset = face.kit.createSubset();
    this.widths = [face.kit.getGlyph(0).advanceWidth * face.scale];
  }

  /** Whether anything was drawn with this font; an unused font is not written. */
  get used(): boolean {
    return this.widths.length > 1;
  }

  has(codePoint: number): boolean {
    return this.face.kit.hasGlyphForCodePoint(codePoint);
  }

  /** Shapes a stretch of text into clusters in drawing order; see `shapeText`. */
  shape(chars: readonly string[], rtl: boolean): Cluster[] {
    return shapeText(this.face, chars, rtl);
  }

  /**
   * Operators that draw clusters side by side from the current text position, at `size` points.
   *
   * A cluster that is one glyph for its characters is drawn as it is: the ToUnicode map says what
   * it stands for. Any other cluster (reordered, joined or split glyphs) is wrapped in a span
   * with its text as ActualText, so that copying and searching still find the text. Inside such
   * a span the glyphs are drawn from the left, and the last one is made to end where the cluster
   * ends: text extractors take a span's extent from its first and last glyph, and a span that
   * seemed to stop short would read as a gap between letters.
   */
  operators(clusters: readonly Cluster[], size: number): string {
    let out = '';
    let array = '';
    let rise = 0;
    /** Where the PDF's text position is, and where the current cluster starts: from the run's start, in thousandths. */
    let pen = 0;
    let origin = 0;
    const flush = (): void => {
      if (array !== '') out += `[${array}] TJ\n`;
      array = '';
    };
    const draw = (glyph: ShapedGlyph, code: number, x: number): void => {
      if (glyph.dy !== rise) {
        flush();
        out += `${num((glyph.dy * size) / 1000)} Ts\n`;
        rise = glyph.dy;
      }
      const shift = Math.round(x - pen);
      // A number in a TJ array moves the pen left, so a shift to the right is written negative.
      if (shift !== 0) array += String(-shift);
      array += `<${hex4(code)}>`;
      pen += shift + glyph.natural;
    };

    for (const cluster of clusters) {
      if (this.isPlain(cluster)) {
        const [glyph] = cluster.glyphs;
        draw(glyph, this.codeOf(glyph), origin + glyph.dx);
      } else {
        flush();
        out += `/Span <</ActualText ${textString(cluster.text)}>> BDC\n`;
        let x = origin;
        const placed = cluster.glyphs.map((glyph) => {
          const at = x + glyph.dx;
          x += glyph.advance;
          return { glyph, at };
        });
        placed.sort((a, b) => a.at - b.at);
        placed.forEach(({ glyph, at }, index) => {
          const code = this.codeOf(glyph);
          // Character spacing, in hundredths of a point, carries the last glyph to the cluster's end.
          const short = origin + cluster.width - (pen + Math.round(at - pen) + glyph.natural);
          const spacing = index === placed.length - 1 ? Math.round((short * size) / 10) / 100 : 0;
          if (spacing === 0) {
            draw(glyph, code, at);
          } else {
            flush();
            out += `${num(spacing)} Tc\n`;
            draw(glyph, code, at);
            flush();
            out += '0 Tc\n';
            pen += (spacing * 1000) / size;
          }
        });
        flush();
        out += 'EMC\n';
      }
      origin += cluster.width;
    }
    flush();
    return rise === 0 ? out : `${out}0 Ts\n`;
  }

  /** Writes the font's objects and returns the number of the font object. Call once, after all text is drawn. */
  write(writer: PdfWriter): number {
    const { kit, scale, cff } = this.face;
    const program = this.subset.encode();
    const file = writer.stream(program, cff ? ' /Subtype /CIDFontType0C' : ` /Length1 ${program.length}`);
    const baseName = `${this.subsetTag()}+${kit.postscriptName ?? 'Font'}`;
    const box = [kit.bbox.minX, kit.bbox.minY, kit.bbox.maxX, kit.bbox.maxY].map((value) => num(value * scale));
    const descriptor = writer.object(
      [
        `<< /Type /FontDescriptor /FontName ${pdfName(baseName)}`,
        // Symbolic: the font's glyphs are reached by number, not through a Latin encoding.
        `/Flags ${kit.italicAngle === 0 ? 4 : 68} /FontBBox [${box.join(' ')}] /ItalicAngle ${num(kit.italicAngle)}`,
        `/Ascent ${num(kit.ascent * scale)} /Descent ${num(kit.descent * scale)}`,
        `/CapHeight ${num((kit.capHeight || kit.ascent) * scale)} /StemV 80`,
        `/${cff ? 'FontFile3' : 'FontFile2'} ${ref(file)} >>`,
      ].join('\n'),
    );
    const descendant = writer.object(
      [
        `<< /Type /Font /Subtype /${cff ? 'CIDFontType0' : 'CIDFontType2'} /BaseFont ${pdfName(baseName)}`,
        '/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >>',
        `/FontDescriptor ${ref(descriptor)} /DW 1000`,
        `/W [0 [${this.widths.map(num).join(' ')}]]${cff ? '' : ' /CIDToGIDMap /Identity'} >>`,
      ].join('\n'),
    );
    const toUnicode = writer.stream(ascii.encode(this.unicodeMap()));
    return writer.object(
      [
        // PDF 32000-1, 9.7.6.1: over a CFF font the name also carries the encoding's name.
        `<< /Type /Font /Subtype /Type0 /BaseFont ${pdfName(cff ? `${baseName}-Identity-H` : baseName)}`,
        `/Encoding /Identity-H /DescendantFonts [${ref(descendant)}] /ToUnicode ${ref(toUnicode)} >>`,
      ].join('\n'),
    );
  }

  /** The glyph's number in the subset, which is its character code in this PDF. */
  private codeOf(glyph: ShapedGlyph): number {
    const code = this.subset.includeGlyph(glyph.id);
    if (code === this.widths.length) {
      this.widths.push(glyph.natural);
      this.hash = Math.imul(this.hash ^ glyph.id, 0x01000193);
    }
    return code;
  }

  /**
   * Whether the ToUnicode map can speak for the cluster: it is one glyph for its characters, and
   * that glyph stands for the same characters wherever else this document draws it alone. (Fonts
   * do share a glyph between letters: Arabic letters that differ only in their dots, for one.)
   */
  private isPlain(cluster: Cluster): boolean {
    if (!cluster.single) return false;
    const code = this.codeOf(cluster.glyphs[0]);
    if (this.unicode[code] === undefined) this.unicode[code] = cluster.text;
    return this.unicode[code] === cluster.text;
  }

  /**
   * Six letters in front of the font's name mark it as a subset (9.6.4). They follow from the
   * glyphs in it, so two different subsets of one font never carry the same name, which matters
   * when PDFs are later merged.
   */
  private subsetTag(): string {
    let rest = this.hash >>> 0;
    let tag = '';
    for (let i = 0; i < 6; i++) {
      tag += String.fromCharCode(65 + (rest % 26));
      rest = Math.floor(rest / 26);
    }
    return tag;
  }

  /** The ToUnicode CMap: for a glyph code, the characters a reader gets when copying that glyph. */
  private unicodeMap(): string {
    const entries: string[] = [];
    this.unicode.forEach((chars, code) => entries.push(`<${hex4(code)}> <${utf16Hex(chars)}>`));
    const blocks: string[] = [];
    for (let at = 0; at < entries.length; at += BFCHAR_BLOCK) {
      const block = entries.slice(at, at + BFCHAR_BLOCK);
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
