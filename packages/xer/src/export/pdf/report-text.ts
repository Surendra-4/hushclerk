const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function twoDigits(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}

/** A model date as P6 prints one by default: 02-Mar-26. */
export function formatDay(date: Date): string {
  return `${twoDigits(date.getUTCDate())}-${MONTHS[date.getUTCMonth()]}-${twoDigits(date.getUTCFullYear() % 100)}`;
}

/** A date of an activity; an actual date is followed by "A", as in P6. Empty without a date. */
export function formatActivityDay(date: Date | null, actual: boolean): string {
  if (date === null) return '';
  return actual ? `${formatDay(date)} A` : formatDay(date);
}

/** A number of days to two decimals at most, without trailing zeros; empty for null. */
export function formatDays(days: number | null): string {
  return days === null ? '' : String(Math.round(days * 100) / 100 + 0);
}
