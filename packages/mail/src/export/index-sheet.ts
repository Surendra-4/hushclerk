import { writeCsv, writeXlsx, type CellValue, type SheetColumn } from '@odt/sheets';
import type { MailMessage, Mailbox } from '../model';
import { recipientList } from './address-text';
import { folderPlaces } from './folders';
import { messageIds as parseMessageIds } from './mime/headers';
import { WallClock, isValidDate, wallTimeAsUtc, type WallTime } from './wall-clock';

export type IndexFormat = 'xlsx' | 'csv';

export interface IndexOptions {
  format: IndexFormat;
  /** IANA time zone the Date column is shown in, such as "Asia/Kolkata". Default "UTC". */
  timeZone?: string;
}

/** Excel runs a CSV field that starts with one of these as a formula. */
const FORMULA_START = /^[=+\-@\t\r]/;

/** The index's columns. `withFile` adds the path of each message's file inside the export. */
export function indexColumns(timeZone: string, withFile: boolean): SheetColumn[] {
  const columns: SheetColumn[] = [
    { header: 'Folder', type: 'text' },
    { header: `Date (${timeZone})`, type: 'datetime' },
    { header: 'From name', type: 'text' },
    { header: 'From address', type: 'text' },
    { header: 'To', type: 'text' },
    { header: 'Cc', type: 'text' },
    { header: 'Bcc', type: 'text' },
    { header: 'Subject', type: 'text' },
    { header: 'Attachments', type: 'number' },
    { header: 'Attachment names', type: 'text' },
    { header: 'Message ID', type: 'text' },
  ];
  if (withFile) columns.push({ header: 'File', type: 'text' });
  return columns;
}

/** One message's row; `file` belongs to the File column. */
export function indexRow(folder: string, message: MailMessage, time: WallTime | null, file?: string): CellValue[] {
  const row: CellValue[] = [
    folder,
    time === null ? null : wallTimeAsUtc(time),
    message.from?.name ?? '',
    message.from?.address ?? '',
    recipientList(message.to),
    recipientList(message.cc),
    recipientList(message.bcc),
    message.subject,
    message.attachments.length,
    message.attachments.map((attachment) => attachment.fileName).join('; '),
    parseMessageIds(message.messageId ?? '')[0] ?? '',
  ];
  if (file !== undefined) row.push(file);
  return row;
}

/**
 * Mail is written by strangers, and a spreadsheet program runs a CSV field beginning with "=",
 * "+", "-" or "@" as a formula. Such a field gets a leading apostrophe, which makes it text.
 * A workbook needs no such care: its cells are typed.
 */
async function* formulaSafe(rows: AsyncIterable<CellValue[]>): AsyncGenerator<CellValue[]> {
  for await (const row of rows) {
    yield row.map((value) => (typeof value === 'string' && FORMULA_START.test(value) ? `'${value}` : value));
  }
}

/** Writes the index from rows that are produced as the consumer asks for them. */
export function writeIndex(
  format: IndexFormat,
  columns: SheetColumn[],
  rows: AsyncIterable<CellValue[]>,
): Promise<Blob> {
  return format === 'csv'
    ? writeCsv({ columns, rows: formulaSafe(rows) })
    : writeXlsx([{ name: 'Messages', columns, rows }]);
}

/**
 * A spreadsheet that lists the given messages, one per row: folder, date, sender name and
 * address, To, Cc, Bcc, subject, number and names of attachments, and message id.
 *
 * 'xlsx' gives a workbook with real dates; 'csv' gives UTF-8 text for anything else, in which a
 * field that a spreadsheet program would run as a formula starts with an apostrophe. Messages
 * are read one at a time as the rows are written.
 */
export async function messagesToIndex(
  mailbox: Mailbox,
  messageIds: Iterable<string>,
  options: IndexOptions,
): Promise<Blob> {
  const clock = new WallClock(options.timeZone);
  const places = folderPlaces(mailbox.folders);
  async function* rows(): AsyncGenerator<CellValue[]> {
    for (const id of messageIds) {
      const message = await mailbox.message(id);
      const time = isValidDate(message.date) ? clock.at(message.date) : null;
      yield indexRow(places.get(message.folderId)?.label ?? '', message, time);
    }
  }
  return writeIndex(options.format, indexColumns(clock.timeZone, false), rows());
}
