import { MailExportError } from './errors';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

/** An instant as a clock in some time zone shows it. */
export interface WallTime {
  year: number;
  /** 1 to 12. */
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  /** 0 for Sunday. */
  weekday: number;
  /** Minutes this clock is ahead of UTC at that instant. */
  offsetMinutes: number;
}

/** Sources yield dates that failed to parse as invalid Date objects; those count as no date. */
export function isValidDate(date: Date | null): date is Date {
  return date !== null && !Number.isNaN(date.getTime());
}

/** Reads instants as date and time in one IANA time zone, daylight saving included. */
export class WallClock {
  readonly timeZone: string;
  private readonly format: Intl.DateTimeFormat;

  /** Throws MailExportError `bad-time-zone` for a zone the runtime does not know. */
  constructor(timeZone: string = 'UTC') {
    try {
      this.format = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hourCycle: 'h23',
        year: 'numeric',
        month: 'numeric',
        day: 'numeric',
        hour: 'numeric',
        minute: 'numeric',
        second: 'numeric',
      });
    } catch (cause) {
      throw new MailExportError('bad-time-zone', `Unknown time zone "${timeZone}"`, { cause });
    }
    // Kept as the caller wrote it: the runtime's own spelling can be an older one ("Asia/Calcutta").
    this.timeZone = timeZone;
  }

  at(date: Date): WallTime {
    const field: Record<string, number> = {};
    for (const part of this.format.formatToParts(date)) field[part.type] = Number(part.value);
    const asUtc = Date.UTC(field.year, field.month - 1, field.day, field.hour, field.minute, field.second);
    return {
      year: field.year,
      month: field.month,
      day: field.day,
      hour: field.hour,
      minute: field.minute,
      second: field.second,
      weekday: new Date(asUtc).getUTCDay(),
      offsetMinutes: Math.round((asUtc - Math.floor(date.getTime() / 1000) * 1000) / 60_000),
    };
  }
}

function two(value: number): string {
  return String(value).padStart(2, '0');
}

/** A Date whose UTC fields hold the wall time, which is how @odt/sheets takes a time to show. */
export function wallTimeAsUtc(time: WallTime): Date {
  return new Date(Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second));
}

/** "2024-03-21 1405": sorts by time and is legal in a file name. */
export function fileStamp(time: WallTime): string {
  return `${time.year}-${two(time.month)}-${two(time.day)} ${two(time.hour)}${two(time.minute)}`;
}

/** "2024-03-21 14:05". */
export function shortDate(time: WallTime): string {
  return `${time.year}-${two(time.month)}-${two(time.day)} ${two(time.hour)}:${two(time.minute)}`;
}

function offsetLabel(minutes: number): string {
  if (minutes === 0) return 'UTC';
  const size = Math.abs(minutes);
  return `UTC${minutes < 0 ? '-' : '+'}${two(Math.floor(size / 60))}:${two(size % 60)}`;
}

/** "Thursday, 21 March 2024, 14:05:09 (UTC+05:30)": unambiguous wherever it is read. */
export function longDate(time: WallTime): string {
  const day = `${WEEKDAYS[time.weekday]}, ${time.day} ${MONTHS[time.month - 1]} ${time.year}`;
  return `${day}, ${two(time.hour)}:${two(time.minute)}:${two(time.second)} (${offsetLabel(time.offsetMinutes)})`;
}
