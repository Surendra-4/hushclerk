import type { XerWarning, XerWarningCode } from './types';

/** Collects what went wrong while reading, counted by kind and table, and words it at the end. */
export interface Issues {
  add(code: XerWarningCode, table: string | null, count?: number): void;
  warnings(): XerWarning[];
}

function plural(count: number, one: string, many: string): string {
  return `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;
}

function describe(code: XerWarningCode, table: string | null, count: number): string {
  const rows = plural(count, 'row', 'rows');
  const where = table === null ? '' : ` of ${table}`;
  switch (code) {
    case 'truncated':
      return table === null
        ? 'The file ends without its end marker, so part of the schedule may be missing.'
        : `The file ends without its end marker, in or after table ${table}, so part of the schedule may be missing.`;
    case 'ragged-rows':
      return `${rows}${where} ${count === 1 ? 'has' : 'have'} more or fewer values than the table has fields.`;
    case 'bad-rows':
      return `${rows}${where} ${count === 1 ? 'was' : 'were'} left out: no id, or the id of an earlier row.`;
    case 'orphan-rows':
      return `${rows}${where} ${count === 1 ? 'was' : 'were'} left out: what ${count === 1 ? 'it belongs' : 'they belong'} to is not in the file.`;
    case 'external-relationships':
      return `${plural(count, 'relationship was', 'relationships were')} left out: one of the two activities is not in the file.`;
    case 'unreadable-values':
      return `${plural(count, 'value', 'values')}${where} could not be read as a date, a number or a known code, and ${count === 1 ? 'is' : 'are'} treated as empty.`;
    case 'unreadable-calendars':
      return `${plural(count, 'calendar has', 'calendars have')} working time that could not be read; a standard working week is assumed for ${count === 1 ? 'it' : 'them'}.`;
    case 'missing-calendars':
      return `${plural(count, 'activity uses', 'activities use')} a calendar that is not in the file.`;
    case 'suspect-encoding':
      return `${plural(count, 'name or note is', 'names and notes are')} mostly accented letters when read as Windows-1252: the file was probably written in another code page.`;
  }
}

export function createIssues(): Issues {
  const counts = new Map<string, { code: XerWarningCode; table: string | null; count: number }>();
  return {
    add(code, table, count = 1) {
      if (count <= 0) return;
      const key = `${code}\t${table ?? ''}`;
      const entry = counts.get(key);
      if (entry === undefined) counts.set(key, { code, table, count });
      else entry.count += count;
    },
    warnings() {
      return [...counts.values()].map(({ code, table, count }) => ({
        code,
        message: describe(code, table, count),
        table,
        count,
      }));
    },
  };
}
