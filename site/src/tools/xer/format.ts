/**
 * Dates, durations and percentages written the way Primavera P6 prints them with its default
 * preferences, so that a column here reads the same as the column in a printout.
 *
 * A time is the engine's kind of time: milliseconds whose UTC fields hold the wall-clock time
 * written in the file. Nothing here goes through the visitor's time zone.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

/** What P6 writes after a date: A for an actual date, an asterisk for one held by a constraint. */
export type DateMark = 'actual' | 'constrained' | null;

const two = (value: number): string => String(value).padStart(2, '0');

/** A date as dd-Mmm-yy: 02-Mar-26. */
export function formatDate(time: number): string {
  const date = new Date(time);
  return `${two(date.getUTCDate())}-${MONTHS[date.getUTCMonth()]}-${two(date.getUTCFullYear() % 100)}`;
}

/** A Start or Finish cell: the date, then P6's mark. Empty when the activity has no such date. */
export function formatDateCell(time: number | null, mark: DateMark): string {
  if (time === null) return '';
  const date = formatDate(time);
  return mark === 'actual' ? `${date} A` : mark === 'constrained' ? `${date}*` : date;
}

/** A date as the two functions above write it, with its mark. In brackets, so that a text can be split at its dates. */
export const WRITTEN_DATE = /(\d\d-[A-Z][a-z]{2}-\d\d(?: A\b|\*)?)/;

/** From one date to another, as a planner would say it. Empty when either is missing. */
export function formatSpan(start: number | null, finish: number | null): string {
  return start === null || finish === null ? '' : `${formatDate(start)} to ${formatDate(finish)}`;
}

/**
 * At most two decimal places, without trailing zeros and without a minus sign on zero. A half
 * rounds away from zero, so a float of -2.125 days reads -2.13 as 2.125 reads 2.13.
 */
function tidyNumber(value: number): string {
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * 100)) / 100;
  return String(rounded === 0 ? 0 : rounded);
}

/** A duration or a float in days, with P6's label: 10d, 2.5d, -3d. */
export function formatDays(days: number): string {
  return `${tidyNumber(days)}d`;
}

/** A percentage of 0 to 100: 45%, 37.5%. */
export function formatPercent(percent: number): string {
  return `${tidyNumber(percent)}%`;
}

/** A number of days in a sentence: "1 day", "12 days", "2.5 days". */
export function daysInWords(days: number): string {
  const amount = tidyNumber(Math.abs(days));
  return `${amount} ${amount === '1' ? 'day' : 'days'}`;
}
