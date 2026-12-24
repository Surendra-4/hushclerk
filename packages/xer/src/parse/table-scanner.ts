import type { TableSummary } from '../model/types';
import { parseDateTime, parseNumberText, parsePlainInteger, parsePlainNumber } from './field-values';

const TAB = 0x09;
const LF = 0x0a;
const CR = 0x0d;
const PERCENT = 0x25;
const QUOTE = 0x22;
const UPPER_E = 0x45;
const UPPER_F = 0x46;
const UPPER_R = 0x52;
const UPPER_T = 0x54;
const UPPER_Y = 0x59;

/** Short ASCII values are cheaper to build from char codes than to hand to a TextDecoder. */
const SHORT_TEXT = 64;

/** Reads the rows of one table, one at a time, by column. */
export interface RowReader {
  /** Position of a field in this table, or -1 when the table does not have it. Names are matched without regard to case. */
  column(field: string): number;
  /** Moves to the next row; false when the table has no more. */
  next(): boolean;
  /** The value as text; '' when the row or the table does not have the column. */
  text(column: number): string;
  /** Null when the value is empty or is not a number. */
  number(column: number): number | null;
  /** Null when the value is empty or is not a whole number. */
  integer(column: number): number | null;
  /**
   * A row key: the number for digits alone, which is what P6 writes; the text for anything else,
   * which files from other tools may hold; null when empty.
   */
  key(column: number): number | string | null;
  /** Null when the value is empty or is not a date. Equal dates of one row come back as the same object. */
  date(column: number): Date | null;
  /** True for "Y". */
  flag(column: number): boolean;
  /** Counts a value the caller could not make sense of, for the warning about unreadable values. */
  reportUnreadable(): void;
}

export type TableHandler = (rows: RowReader) => void;

export interface ScannedFile {
  /** The values of the ERMHDR line, after the tag. */
  header: string[];
  tables: TableSummary[];
  /** False when the file stops before its %E line. */
  complete: boolean;
  /** Rows whose number of values differs from their table's number of fields, by table. */
  raggedRows: Map<string, number>;
  /** Values that are not empty and could not be read as the type asked for, by table. */
  unreadableValues: Map<string, number>;
  /**
   * How many of the text values that were asked for are mostly bytes above 0x7F: the mark of text
   * in a script that is not Latin, whatever encoding it was then decoded with.
   */
  highByteValues: number;
}

function bump(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

/**
 * Walks an XER file: an ERMHDR line, then tables, each a `%T name` line, a `%F` line of field
 * names and `%R` rows of tab-separated values, up to a closing `%E`. `start` is the offset of
 * the ERMHDR tag. Tables with a handler (keyed by upper-case name) are handed to it; the rest are
 * only counted.
 *
 * It works on the bytes, not on decoded text, for two reasons. Numbers and dates, most of a
 * schedule, are read without creating a string. And the names that are kept become small strings
 * of their own instead of slices that would hold the text of the whole file in memory.
 * Tab, the line break characters and "%" never occur inside a multi-byte character of any
 * encoding P6 writes, so cutting on bytes is safe.
 */
export function scanTables(
  bytes: Uint8Array,
  start: number,
  decoder: TextDecoder,
  handlers: ReadonlyMap<string, TableHandler>,
): ScannedFile {
  // A copy cut short on a full disk or a failed transfer is often padded with zero bytes.
  let end = bytes.length;
  while (end > start && bytes[end - 1] === 0) end--;

  let pos = start;
  // Offsets of the current record's tokens; token 0 is the tag, so column c is token c + 1.
  let tokenStarts = new Int32Array(128);
  let tokenCount = 0;

  const tables: TableSummary[] = [];
  const raggedRows = new Map<string, number>();
  const unreadableValues = new Map<string, number>();
  let table: TableSummary | undefined;
  let columns = new Map<string, number>();
  const shortText: number[] = [];
  const rowDates: Date[] = [];
  let highByteValues = 0;

  const isTagAt = (at: number): boolean => {
    if (bytes[at] !== PERCENT || at + 1 >= end) return false;
    const letter = bytes[at + 1] | 0x20;
    if (letter < 0x61 || letter > 0x7a) return false;
    const after = at + 2 < end ? bytes[at + 2] : LF;
    return after === TAB || after === CR || after === LF;
  };

  /** Skips the line at `from` and the line breaks after it. */
  const nextLine = (from: number): number => {
    let at = from;
    while (at < end && bytes[at] !== LF && bytes[at] !== CR) at++;
    while (at < end && (bytes[at] === LF || bytes[at] === CR)) at++;
    return at;
  };

  /**
   * Reads the record starting at `pos` and moves `pos` to the record after it. A record normally
   * is one line, ended by CR LF, LF or CR. But a value may contain line breaks, so the record
   * runs on until a line that starts with a tag. Returns false when the end of the file cut the
   * record off.
   */
  const readRecord = (): boolean => {
    tokenCount = 1;
    tokenStarts[0] = pos;
    let i = pos;
    for (;;) {
      if (i >= end) {
        pos = end;
        tokenStarts[tokenCount] = end + 1;
        return false;
      }
      const c = bytes[i];
      if (c === TAB) {
        if (tokenCount + 1 >= tokenStarts.length) {
          const grown = new Int32Array(tokenStarts.length * 2);
          grown.set(tokenStarts);
          tokenStarts = grown;
        }
        tokenStarts[tokenCount++] = i + 1;
        i++;
      } else if (c === LF || c === CR) {
        let next = i + 1;
        while (next < end && (bytes[next] === LF || bytes[next] === CR)) next++;
        if (next >= end || isTagAt(next)) {
          pos = next;
          tokenStarts[tokenCount] = i + 1;
          return true;
        }
        i = next;
      } else {
        i++;
      }
    }
  };

  const decode = (from: number, to: number): string => {
    const length = to - from;
    if (length <= 0) return '';
    let quoted = false;
    let high = 0;
    for (let i = from; i < to; i++) {
      const c = bytes[i];
      if (c >= 0x80) high++;
      else if (c === QUOTE) quoted = true;
    }
    const plain = high === 0 && length <= SHORT_TEXT;
    // In Western European text an accented letter stands among plain ones. A value that is
    // two-fifths high bytes or more is Cyrillic, Greek, Arabic, Hebrew, Thai or East Asian.
    if (high >= 4 && high * 5 >= length * 2) highByteValues++;
    let text: string;
    if (plain) {
      shortText.length = length;
      for (let i = 0; i < length; i++) shortText[i] = bytes[from + i];
      text = String.fromCharCode.apply(null, shortText);
    } else {
      text = decoder.decode(bytes.subarray(from, to));
    }
    // P6 writes a double quote inside a value as two.
    return quoted ? text.replaceAll('""', '"') : text;
  };

  const tokenText = (token: number): string => decode(tokenStarts[token], tokenStarts[token + 1] - 1);

  const unreadable = (): void => {
    if (table !== undefined) bump(unreadableValues, table.name);
  };

  const rows: RowReader = {
    column: (field) => columns.get(field.toLowerCase()) ?? -1,
    next: () => {
      if (pos >= end || bytes[pos] !== PERCENT || bytes[pos + 1] !== UPPER_R || !isTagAt(pos)) return false;
      // The last row of a file that was cut short is likely cut short itself: better no value
      // than a number or a date missing its last digits.
      if (!readRecord()) return false;
      rowDates.length = 0;
      if (table !== undefined) {
        table.rowCount++;
        if (tokenCount - 1 !== table.fields.length) bump(raggedRows, table.name);
      }
      return true;
    },
    text: (column) => (column < 0 || column + 1 >= tokenCount ? '' : tokenText(column + 1)),
    number: (column) => {
      if (column < 0 || column + 1 >= tokenCount) return null;
      const from = tokenStarts[column + 1];
      const to = tokenStarts[column + 2] - 1;
      if (from >= to) return null;
      const value = parsePlainNumber(bytes, from, to) ?? parseNumberText(decode(from, to));
      if (value === undefined) unreadable();
      return value ?? null;
    },
    integer: (column) => {
      if (column < 0 || column + 1 >= tokenCount) return null;
      const from = tokenStarts[column + 1];
      const to = tokenStarts[column + 2] - 1;
      if (from >= to) return null;
      const value = parsePlainInteger(bytes, from, to) ?? parseNumberText(decode(from, to));
      if (value === undefined || !Number.isSafeInteger(value)) {
        unreadable();
        return null;
      }
      return value;
    },
    key: (column) => {
      if (column < 0 || column + 1 >= tokenCount) return null;
      const from = tokenStarts[column + 1];
      const to = tokenStarts[column + 2] - 1;
      if (from >= to) return null;
      const value = parsePlainInteger(bytes, from, to);
      return value !== undefined && value >= 0 ? value : decode(from, to);
    },
    date: (column) => {
      if (column < 0 || column + 1 >= tokenCount) return null;
      const from = tokenStarts[column + 1];
      const to = tokenStarts[column + 2] - 1;
      if (from >= to) return null;
      const time = parseDateTime(bytes, from, to);
      if (time === undefined) {
        unreadable();
        return null;
      }
      // A row repeats the same moment in several columns (early, remaining early and planned
      // start of work not yet begun); one Date serves them all, which halves the Dates of a file.
      for (let i = 0; i < rowDates.length; i++) {
        if (rowDates[i].getTime() === time) return rowDates[i];
      }
      const date = new Date(time);
      rowDates.push(date);
      return date;
    },
    flag: (column) => column >= 0 && column + 1 < tokenCount && bytes[tokenStarts[column + 1]] === UPPER_Y,
    reportUnreadable: unreadable,
  };

  readRecord();
  const header: string[] = [];
  for (let token = 1; token < tokenCount; token++) header.push(tokenText(token));

  let complete = false;
  while (pos < end) {
    if (!isTagAt(pos)) {
      pos = nextLine(pos);
      continue;
    }
    const tag = bytes[pos + 1];
    if (tag === UPPER_E) {
      complete = true;
      break;
    }
    if (tag === UPPER_T) {
      readRecord();
      table = { name: tokenCount > 1 ? tokenText(1).trim() : '', fields: [], rowCount: 0 };
      tables.push(table);
      columns = new Map();
    } else if (tag === UPPER_F) {
      readRecord();
      if (table !== undefined) {
        columns = new Map();
        table.fields = [];
        for (let token = 1; token < tokenCount; token++) {
          const field = tokenText(token).trim();
          table.fields.push(field);
          if (!columns.has(field.toLowerCase())) columns.set(field.toLowerCase(), token - 1);
        }
      }
    } else if (tag === UPPER_R) {
      const handler = table === undefined ? undefined : handlers.get(table.name.toUpperCase());
      if (handler !== undefined) handler(rows);
      // Rows the handler left unread, and those of tables nobody reads, are still counted.
      while (rows.next());
    } else {
      pos = nextLine(pos);
    }
  }

  return { header, tables, complete, raggedRows, unreadableValues, highByteValues };
}
