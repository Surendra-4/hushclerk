import type { Mailbox } from '../model';
import { MailExportError } from './errors';
import type { MessagePdfRenderer } from './pdf/message-pdf';
import { WallClock, isValidDate } from './wall-clock';

export type PageSize = 'a4' | 'letter';

/** The fonts and the page that PDFs are made with. */
export interface PdfSetup {
  /**
   * Font files as bytes, most preferred first: TrueType or OpenType (.ttf or .otf; not .woff or
   * .woff2). Each character is drawn with the first font that has it, so give a text font such
   * as Noto Sans first and fonts for other scripts after it. A character that no font has is
   * shown as a placeholder. Only the glyphs a message uses are embedded in its PDF.
   */
  fonts: Uint8Array[];
  /**
   * Bold fonts for the subject line: one font, or several in order of preference as for `fonts`.
   * A character that none of them has is drawn with the regular fonts. Default: the regular fonts.
   */
  boldFont?: Uint8Array | Uint8Array[];
  /** Default 'a4'. */
  pageSize?: PageSize;
}

export interface PdfOptions extends PdfSetup {
  /** IANA time zone the message's date is shown in, such as "Asia/Kolkata". Default "UTC". */
  timeZone?: string;
}

/**
 * Loads the PDF code on first use. It brings the font engine with it, which is most of this
 * package's size and which the other exports never need.
 */
export async function loadPdfRenderer(setup: PdfSetup): Promise<MessagePdfRenderer> {
  if (setup.fonts.length === 0) throw new MailExportError('bad-request', 'A PDF needs at least one font');
  const { MessagePdfRenderer } = await import('./pdf/message-pdf');
  return new MessagePdfRenderer(setup);
}

/**
 * One message as a PDF to read or print: the subject, a header block (From, To, Cc, Bcc, Date,
 * attachment names) and the body as text. The plain-text body is used when the message has one;
 * otherwise the HTML body is turned into text that keeps paragraphs, lists, quoted replies, table
 * rows and link addresses, without images, scripts or styling. Text runs right to left where the
 * script does. The same message and options always give the same bytes.
 *
 * Rejects with MailExportError: `bad-request` without fonts, `bad-font` for a font that cannot be
 * used, `bad-time-zone` for an unknown zone.
 */
export async function messageToPdf(mailbox: Mailbox, messageId: string, options: PdfOptions): Promise<Blob> {
  const clock = new WallClock(options.timeZone);
  const renderer = await loadPdfRenderer(options);
  const message = await mailbox.message(messageId);
  const pdf = renderer.render(message, isValidDate(message.date) ? clock.at(message.date) : null);
  return new Blob([pdf], { type: 'application/pdf' });
}
