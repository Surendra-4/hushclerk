import type { CalendarException, WorkPeriod } from '../model/types';

const MINUTES_PER_DAY = 1440;
const MS_PER_DAY = 86_400_000;
/** Exception dates count days from 30 December 1899, as spreadsheet serial dates do; 25569 is 1 January 1970. */
const SERIAL_OF_UNIX_EPOCH = 25569;
const MAX_DEPTH = 16;

export interface CalendarData {
  /** Working time for each day of the week; index 0 is Sunday. */
  week: WorkPeriod[][];
  exceptions: CalendarException[];
}

interface Node {
  name: string;
  attributes: string[];
  children: Node[];
}

/**
 * Reads the `clndr_data` value of a CALENDAR row, which nests records as
 * `(0||Name(key|value|...)(children))`:
 *
 *     (0||CalendarData()(
 *       (0||DaysOfWeek()(
 *         (0||1()())                                    day 1 is Sunday; no children, no work
 *         (0||2()((0||0(s|08:00|f|12:00)())(0||1(s|13:00|f|17:00)())))
 *         ...))
 *       (0||Exceptions()(
 *         (0||0(d|44197)())                             a day off
 *         (0||1(d|44198)((0||0(s|08:00|f|12:00)()))))))) a day with its own hours
 *
 * The records are separated by nothing, by spaces, or by the DEL characters P6 writes in place
 * of line breaks. Returns undefined when the text is not such a structure.
 */
export function parseCalendarData(text: string): CalendarData | undefined {
  const root = parseRecords(text);
  if (root === undefined) return undefined;
  const days = child(root, 'daysofweek');
  if (days === undefined) return undefined;

  const week: WorkPeriod[][] = [[], [], [], [], [], [], []];
  for (const day of days.children) {
    const number = Number(day.name);
    if (Number.isInteger(number) && number >= 1 && number <= 7) week[number - 1] = workPeriods(day);
  }

  const byDay = new Map<number, CalendarException>();
  for (const exception of child(root, 'exceptions')?.children ?? []) {
    const serial = Number(attribute(exception, 'd'));
    if (!Number.isInteger(serial)) continue;
    const time = (serial - SERIAL_OF_UNIX_EPOCH) * MS_PER_DAY;
    byDay.set(time, { date: new Date(time), work: workPeriods(exception) });
  }
  const exceptions = [...byDay.values()].sort((a, b) => a.date.getTime() - b.date.getTime());
  return { week, exceptions };
}

function child(parent: Node, lowerCaseName: string): Node | undefined {
  return parent.children.find((node) => node.name.toLowerCase() === lowerCaseName);
}

function attribute(node: Node, key: string): string | undefined {
  for (let i = 0; i + 1 < node.attributes.length; i += 2) {
    if (node.attributes[i] === key) return node.attributes[i + 1];
  }
  return undefined;
}

function workPeriods(day: Node): WorkPeriod[] {
  const periods: WorkPeriod[] = [];
  for (const record of day.children) {
    const start = minutesOfDay(attribute(record, 's'));
    let finish = minutesOfDay(attribute(record, 'f'));
    if (start === undefined || finish === undefined) continue;
    // A period that runs to midnight is written with finish 00:00, and a whole day as 00:00 to 00:00.
    if (finish === 0) finish = MINUTES_PER_DAY;
    if (finish > start) periods.push({ start, finish });
  }
  periods.sort((a, b) => a.start - b.start);
  // The calendar arithmetic counts each minute once, so overlapping periods are joined.
  const joined: WorkPeriod[] = [];
  for (const period of periods) {
    const last = joined[joined.length - 1];
    if (last !== undefined && period.start <= last.finish) last.finish = Math.max(last.finish, period.finish);
    else joined.push(period);
  }
  return joined;
}

/** "08:00", "8:00" and the "8:00 AM" of older exports. */
function minutesOfDay(text: string | undefined): number | undefined {
  const match = text === undefined ? null : /^(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*([AaPp])[Mm])?$/.exec(text.trim());
  if (match === null) return undefined;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const half = match[4]?.toLowerCase();
  if (half !== undefined) {
    if (hour < 1 || hour > 12) return undefined;
    hour = (hour % 12) + (half === 'p' ? 12 : 0);
  }
  return hour <= 23 && minute <= 59 ? hour * 60 + minute : undefined;
}

function parseRecords(text: string): Node | undefined {
  let at = 0;

  const skipSeparators = (): void => {
    while (at < text.length) {
      const c = text.charCodeAt(at);
      if (c > 0x20 && c !== 0x7f) break;
      at++;
    }
  };

  const take = (character: string): boolean => {
    if (text[at] !== character) return false;
    at++;
    return true;
  };

  const record = (depth: number): Node | undefined => {
    if (depth > MAX_DEPTH || !take('(')) return undefined;
    const headEnd = text.indexOf('(', at);
    if (headEnd < 0) return undefined;
    const head = text.slice(at, headEnd);
    const attributesEnd = text.indexOf(')', headEnd);
    if (attributesEnd < 0) return undefined;
    const attributes = text.slice(headEnd + 1, attributesEnd);
    at = attributesEnd + 1;
    skipSeparators();
    if (!take('(')) return undefined;
    const children: Node[] = [];
    for (;;) {
      skipSeparators();
      if (text[at] !== '(') break;
      const next = record(depth + 1);
      if (next === undefined) return undefined;
      children.push(next);
    }
    if (!take(')')) return undefined;
    skipSeparators();
    if (!take(')')) return undefined;
    const bars = head.indexOf('||');
    return {
      name: (bars < 0 ? head : head.slice(bars + 2)).trim(),
      attributes: attributes === '' ? [] : attributes.split('|'),
      children,
    };
  };

  skipSeparators();
  return record(0);
}
