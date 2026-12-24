import type { MailMessage } from '../../model';
import { mailboxText, recipientList } from '../address-text';
import { htmlLines, textLines, type BodyLine } from '../html-text';
import type { PdfSetup } from '../pdf';
import { longDate, type WallTime } from '../wall-clock';
import { loadFontFace } from './font-face';
import { PdfWriter, num, ref, textString } from './pdf-writer';
import { FontStack, Typesetter, type TextLine, type TextStyle } from './typesetter';

/** Page sizes in points. */
const PAGE_SIZES = { a4: [595.28, 841.89], letter: [612, 792] } as const;

const MARGIN = 56;
const FOOTER_BASELINE = 30;
const LABEL_COLUMN = 72;
const QUOTE_INDENT = 14;
const LIST_INDENT = 16;
const MARKER_GAP = 5;
/** Deeply nested quotes and lists stop moving right here, so that a column of text always remains. */
const MAX_INDENT_SHARE = 0.4;
const RULE_HEIGHT = 14;
const RULE_GRAY = 0.8;
/** Height of capital letters relative to the font size, used to centre text in its line. */
const CAP_HEIGHT = 0.72;

const TITLE: TextStyle = { size: 15, lineHeight: 20, gray: 0, bold: true };
const LABEL: TextStyle = { size: 9, lineHeight: 14, gray: 0.4, bold: false };
const VALUE: TextStyle = { size: 9.5, lineHeight: 14, gray: 0, bold: false };
const BODY: TextStyle = { size: 10.5, lineHeight: 15, gray: 0, bold: false };
const FOOTER: TextStyle = { size: 8, lineHeight: 10, gray: 0.4, bold: false };

const ascii = new TextEncoder();

/** A label or bullet drawn on a paragraph's first line. */
interface Marker {
  text: string;
  style: TextStyle;
  /** Where it starts; left out, it ends just before the paragraph's text. */
  x?: number;
}

function bodyLines(message: MailMessage): BodyLine[] {
  if (message.text !== null && message.text.trim() !== '') return textLines(message.text);
  return message.html === null ? [] : htmlLines(message.html);
}

/** Lays one message out on pages and writes the PDF. */
class MessageDocument {
  private readonly type: Typesetter;
  private readonly width: number;
  private readonly height: number;
  /** The content operators of each page. */
  private readonly pages: string[][] = [];
  /** Top of the next line on the current page. */
  private top = 0;

  constructor(stack: FontStack, size: readonly [number, number]) {
    this.type = new Typesetter(stack);
    [this.width, this.height] = size;
  }

  build(message: MailMessage, time: WallTime | null): Uint8Array<ArrayBuffer> {
    const subject = message.subject.trim() === '' ? '(no subject)' : message.subject;
    const sender = message.from === null ? '' : mailboxText(message.from);
    this.paragraph(subject, TITLE, MARGIN, 'auto');
    this.rule();
    const fields: [string, string][] = [
      ['From', sender],
      ['To', recipientList(message.to)],
      ['Cc', recipientList(message.cc)],
      ['Bcc', recipientList(message.bcc)],
      ['Date', time === null ? '' : longDate(time)],
      ['Attachments', message.attachments.map((attachment) => attachment.fileName || '(unnamed)').join('; ')],
    ];
    for (const [label, value] of fields) {
      const marker: Marker = { text: `${label}:`, style: LABEL, x: MARGIN };
      if (value !== '') this.paragraph(value, VALUE, MARGIN + LABEL_COLUMN, 'ltr', marker);
    }
    this.rule();

    const maxIndent = (this.width - 2 * MARGIN) * MAX_INDENT_SHARE;
    for (const line of bodyLines(message)) {
      if (line.text === '') {
        this.blank(BODY.lineHeight);
        continue;
      }
      const marker: Marker | undefined = line.marker === '' ? undefined : { text: line.marker, style: BODY };
      // A marker always has room in front of it, even on an item that stands outside any list.
      const levels = Math.max(line.list, marker === undefined ? 0 : 1);
      const left = MARGIN + Math.min(line.quote * QUOTE_INDENT + levels * LIST_INDENT, maxIndent);
      this.paragraph(line.text, BODY, left, 'auto', marker);
    }

    this.pages.forEach((page, index) => {
      const [line] = this.type.wrap(`Page ${index + 1} of ${this.pages.length}`, FOOTER, this.width, 'ltr');
      page.push(this.textObject(line, FOOTER, (this.width - line.width) / 2, FOOTER_BASELINE));
    });
    return this.finish(subject, sender);
  }

  /** Reserves a line of `height` points, on a new page when this one is full, and returns its top. */
  private nextLine(height: number): number {
    if (this.pages.length === 0 || this.top - height < MARGIN) {
      this.pages.push([]);
      this.top = this.height - MARGIN;
    }
    this.top -= height;
    return this.top + height;
  }

  private get page(): string[] {
    return this.pages[this.pages.length - 1];
  }

  /** Vertical space, which a page never starts with. */
  private blank(height: number): void {
    if (this.pages.length > 0 && this.top < this.height - MARGIN) this.top -= height;
  }

  private rule(): void {
    const middle = this.nextLine(RULE_HEIGHT) - RULE_HEIGHT / 2;
    this.page.push(`${RULE_GRAY} G 0.5 w ${MARGIN} ${num(middle)} m ${num(this.width - MARGIN)} ${num(middle)} l S\n`);
  }

  /** Draws a paragraph between `left` and the right margin, with `marker` on its first line. */
  private paragraph(text: string, style: TextStyle, left: number, base: 'auto' | 'ltr', marker?: Marker): void {
    const right = this.width - MARGIN;
    this.type.wrap(text, style, right - left, base).forEach((line, index) => {
      const baseline = this.nextLine(style.lineHeight) - (style.lineHeight + CAP_HEIGHT * style.size) / 2;
      if (index === 0 && marker !== undefined) {
        // The marker is written first: a program that reads a page in the order it was written
        // then gets "From:" before the sender, as a person reads it.
        const [mark] = this.type.wrap(marker.text, marker.style, right, 'ltr');
        this.page.push(this.textObject(mark, marker.style, marker.x ?? left - MARKER_GAP - mark.width, baseline));
      }
      this.page.push(this.textObject(line, style, line.rtl ? right - line.width : left, baseline));
    });
  }

  /** One text object that draws a line's runs side by side from `x` on a baseline. */
  private textObject(line: TextLine, style: TextStyle, x: number, baseline: number): string {
    let operators = `BT\n${num(style.gray)} g\n`;
    for (const run of line.runs) {
      operators += `/${run.font.resource} ${num(style.size)} Tf\n1 0 0 1 ${num(x)} ${num(baseline)} Tm\n`;
      operators += run.font.operators(run.clusters, style.size);
      x += (run.clusters.reduce((sum, cluster) => sum + cluster.width, 0) * style.size) / 1000;
    }
    return `${operators}ET\n`;
  }

  private finish(title: string, author: string): Uint8Array<ArrayBuffer> {
    const writer = new PdfWriter();
    const fonts = this.type.usedFonts().map((font) => `/${font.resource} ${ref(font.write(writer))}`);
    const resources = writer.object(`<< /Font << ${fonts.join(' ')} >> >>`);
    const tree = writer.reserve();
    const box = `[0 0 ${num(this.width)} ${num(this.height)}]`;
    const shared = `/Parent ${ref(tree)} /MediaBox ${box} /Resources ${ref(resources)}`;
    const kids = this.pages.map((page) => {
      const content = writer.stream(ascii.encode(page.join('')));
      return writer.object(`<< /Type /Page ${shared} /Contents ${ref(content)} >>`);
    });
    writer.object(`<< /Type /Pages /Kids [${kids.map(ref).join(' ')}] /Count ${kids.length} >>`, tree);
    // A viewer shows the subject in its title bar instead of the file name.
    const viewer = '/ViewerPreferences << /DisplayDocTitle true >>';
    const catalog = writer.object(`<< /Type /Catalog /Pages ${ref(tree)} ${viewer} >>`);
    const info = writer.object(`<< /Title ${textString(title)} /Author ${textString(author)} >>`);
    return writer.finish(catalog, info);
  }
}

/**
 * Makes PDFs of messages with one set of fonts. The fonts are parsed once, when the renderer is
 * made; every PDF then embeds only the glyphs it uses. No creation date or random value goes
 * into a file, so the same message always gives the same bytes.
 */
export class MessagePdfRenderer {
  private readonly stack: FontStack;
  private readonly size: readonly [number, number];

  /** Throws MailExportError `bad-font` for a font that cannot be read or subset. */
  constructor(setup: PdfSetup) {
    const bold = setup.boldFont === undefined ? [] : Array.isArray(setup.boldFont) ? setup.boldFont : [setup.boldFont];
    this.stack = new FontStack(setup.fonts.map(loadFontFace), bold.map(loadFontFace));
    this.size = PAGE_SIZES[setup.pageSize ?? 'a4'];
  }

  /** `time` is the message's date as the reader's clock shows it; null when the message has none. */
  render(message: MailMessage, time: WallTime | null): Uint8Array<ArrayBuffer> {
    return new MessageDocument(this.stack, this.size).build(message, time);
  }
}
