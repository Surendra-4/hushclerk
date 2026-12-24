import { readXer } from '../../../src/index';
import type { XerFile } from '../../../src/index';

/** One row of an XER table, by field name. A field a row leaves out is written empty. */
export type XerRow = Record<string, string | number>;

/**
 * An XER file held as tables of rows, so that a test can write a schedule, change known fields
 * and read both versions through the real reader.
 */
export interface XerDraft {
  /** The values of the ERMHDR line. */
  header: string[];
  tables: Record<string, XerRow[]>;
}

/** The fields of a table: every field any of its rows has, in order of first appearance. */
function fieldsOf(rows: readonly XerRow[]): string[] {
  const fields: string[] = [];
  for (const row of rows) {
    for (const field of Object.keys(row)) {
      if (!fields.includes(field)) fields.push(field);
    }
  }
  return fields;
}

export function xerBytes(draft: XerDraft): Uint8Array {
  const lines = [['ERMHDR', ...draft.header].join('\t')];
  for (const [name, rows] of Object.entries(draft.tables)) {
    const fields = fieldsOf(rows);
    lines.push(`%T\t${name}`, ['%F', ...fields].join('\t'));
    for (const row of rows) lines.push(['%R', ...fields.map((field) => String(row[field] ?? ''))].join('\t'));
  }
  lines.push('%E', '');
  return new TextEncoder().encode(lines.join('\r\n'));
}

export function readDraft(draft: XerDraft): XerFile {
  return readXer(xerBytes(draft));
}

/**
 * An XER file whose records each take one line, as a draft to edit. Row keys and references to
 * them become numbers, like those of a draft written in a test. What `xerBytes` then writes is
 * UTF-8, whatever the encoding of the file was.
 */
export function parseDraft(bytes: Uint8Array, encoding = 'windows-1252'): XerDraft {
  const draft: XerDraft = { header: [], tables: {} };
  let rows: XerRow[] = [];
  let fields: string[] = [];
  for (const line of new TextDecoder(encoding).decode(bytes).split(/\r?\n/)) {
    const [tag, ...values] = line.split('\t');
    if (tag === 'ERMHDR') {
      draft.header = values;
    } else if (tag === '%T') {
      rows = [];
      draft.tables[values[0]] = rows;
    } else if (tag === '%F') {
      fields = values;
    } else if (tag === '%R') {
      const row: XerRow = {};
      fields.forEach((field, i) => {
        const value = values[i] ?? '';
        row[field] = field.endsWith('_id') && /^\d+$/.test(value) ? Number(value) : value;
      });
      rows.push(row);
    }
  }
  return draft;
}

/** The one row of a table whose `field` has `value`. */
export function rowWhere(draft: XerDraft, table: string, field: string, value: string | number): XerRow {
  const matches = draft.tables[table].filter((row) => row[field] === value);
  if (matches.length !== 1) throw new Error(`${matches.length} rows of ${table} have ${field} = ${value}`);
  return matches[0];
}

/** Takes out the rows of a table whose `field` has `value`. */
export function removeRows(draft: XerDraft, table: string, field: string, value: string | number): void {
  draft.tables[table] = draft.tables[table].filter((row) => row[field] !== value);
}

/**
 * Adds `offset` to every row key and every reference to one, as a second export of the same
 * schedule from another database would have them.
 */
export function renumber(draft: XerDraft, offset: number): void {
  for (const rows of Object.values(draft.tables)) {
    for (const row of rows) {
      for (const [field, value] of Object.entries(row)) {
        if (field.endsWith('_id') && typeof value === 'number') row[field] = value + offset;
      }
    }
  }
}

/** `clndr_data` of a calendar: the same hours on each working weekday (1 is Sunday), and whole days off. */
export function calendarData(
  workdays: readonly number[],
  hours: readonly [start: string, finish: string][],
  daysOff: readonly string[],
): string {
  const periods = hours.map(([start, finish], i) => `(0||${i}(s|${start}|f|${finish})())`).join('');
  const week = [1, 2, 3, 4, 5, 6, 7].map((day) => `(0||${day}()(${workdays.includes(day) ? periods : ''}))`).join('');
  const exceptions = daysOff
    .map((day, i) => `(0||${i}(d|${Date.parse(`${day}T00:00:00Z`) / 86_400_000 + 25_569})())`)
    .join('');
  return `(0||CalendarData()((0||DaysOfWeek()(${week}))(0||Exceptions()(${exceptions}))))`;
}
