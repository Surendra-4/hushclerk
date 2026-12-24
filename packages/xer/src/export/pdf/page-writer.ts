import { pdfNumber } from './pdf-syntax';
import type { ReportFont } from './report-fonts';
import type { TextLine } from './text-painter';

/**
 * Writes the content stream of one page as text. A report of some thousand activities is
 * millions of drawing operators; as text they are deflated page by page, where pdf-lib's own
 * drawing calls would keep an object for each until the file is saved.
 *
 * Colours are the three numbers of the `rg` operator, as `pdfColor` makes them.
 */
export class PageWriter {
  private readonly fontName: (font: ReportFont) => string;
  private readonly chunks: string[] = [];
  private fill = '';
  private stroke = '';
  private lineWidth = -1;
  private font = '';

  /** `fontName` gives the name of a font in the page's resources, with its leading slash. */
  constructor(fontName: (font: ReportFont) => string) {
    this.fontName = fontName;
  }

  rectangle(x: number, y: number, width: number, height: number, color: string): void {
    this.fillWith(color);
    this.chunks.push(`${pdfNumber(x)} ${pdfNumber(y)} ${pdfNumber(width)} ${pdfNumber(height)} re f\n`);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: string, width: number): void {
    if (color !== this.stroke) {
      this.chunks.push(`${color} RG\n`);
      this.stroke = color;
    }
    if (width !== this.lineWidth) {
      this.chunks.push(`${pdfNumber(width)} w\n`);
      this.lineWidth = width;
    }
    this.chunks.push(`${pdfNumber(x1)} ${pdfNumber(y1)} m ${pdfNumber(x2)} ${pdfNumber(y2)} l S\n`);
  }

  /** A filled shape through the given corners, as x and y in turn. */
  polygon(corners: readonly number[], color: string): void {
    this.fillWith(color);
    let path = `${pdfNumber(corners[0])} ${pdfNumber(corners[1])} m`;
    for (let i = 2; i < corners.length; i += 2) path += ` ${pdfNumber(corners[i])} ${pdfNumber(corners[i + 1])} l`;
    this.chunks.push(`${path} h f\n`);
  }

  /** A line of text with its left end at `x` on the baseline `y`. */
  text(line: TextLine, x: number, y: number, size: number, color: string): void {
    if (line.parts.length === 0) return;
    this.fillWith(color);
    let text = `BT\n1 0 0 1 ${pdfNumber(x)} ${pdfNumber(y)} Tm\n`;
    for (const part of line.parts) {
      const font = `${this.fontName(part.font)} ${pdfNumber(size)} Tf\n`;
      if (font !== this.font) {
        text += font;
        this.font = font;
      }
      text += part.glyphs.show(size);
    }
    this.chunks.push(`${text}ET\n`);
  }

  content(): string {
    return this.chunks.join('');
  }

  private fillWith(color: string): void {
    if (color === this.fill) return;
    this.chunks.push(`${color} rg\n`);
    this.fill = color;
  }
}
