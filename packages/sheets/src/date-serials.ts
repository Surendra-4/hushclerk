const MS_PER_DAY = 86_400_000;
const SECONDS_PER_DAY = 86_400;

/** 1970-01-01 as a serial number of the 1900 date system. */
const UNIX_EPOCH = 25_569;
/** 1900-02-29. Excel counts this day although 1900 was not a leap year (a bug kept from Lotus 1-2-3). */
const PHANTOM_LEAP_DAY = 60;
/** 9999-12-31, the last day Excel can show. */
const LAST_DAY = 2_958_465;
/** The 1904 date system counts from 1904-01-01, which is this serial number in the 1900 system. */
const DAY_ZERO_1904 = 1_462;

/**
 * Serial number of a date's UTC fields in the 1900 date system, or null when Excel has no date
 * for it (before 1900-01-01 or after 9999-12-31).
 */
export function toSerial(date: Date): number | null {
  const days = date.getTime() / MS_PER_DAY + UNIX_EPOCH;
  const serial = days >= PHANTOM_LEAP_DAY + 1 ? days : days - 1;
  return serial >= 1 && serial < LAST_DAY + 1 ? serial : null;
}

/**
 * A date serial as text: YYYY-MM-DD, followed by HH:MM:SS when it has a time of day. A serial
 * below 1 is a time of day alone. Null when the number is outside the dates Excel can show.
 */
export function serialText(serial: number, date1904: boolean): string | null {
  // Rounding the whole value first lets 23:59:59.7 become midnight of the next day.
  const seconds = Math.round(serial * SECONDS_PER_DAY);
  const wholeDays = Math.floor(seconds / SECONDS_PER_DAY);
  const secondOfDay = seconds - wholeDays * SECONDS_PER_DAY;
  const day = date1904 ? wholeDays + DAY_ZERO_1904 : wholeDays;
  if (wholeDays < 0 || day > LAST_DAY) return null;
  if (wholeDays === 0) return clockText(secondOfDay);
  return secondOfDay === 0 ? dayText(day) : `${dayText(day)} ${clockText(secondOfDay)}`;
}

function dayText(day: number): string {
  if (day === PHANTOM_LEAP_DAY) return '1900-02-29';
  const sinceUnixEpoch = (day > PHANTOM_LEAP_DAY ? day : day + 1) - UNIX_EPOCH;
  return new Date(sinceUnixEpoch * MS_PER_DAY).toISOString().slice(0, 10);
}

function clockText(secondOfDay: number): string {
  const hours = Math.floor(secondOfDay / 3600);
  const minutes = Math.floor(secondOfDay / 60) % 60;
  return `${twoDigits(hours)}:${twoDigits(minutes)}:${twoDigits(secondOfDay % 60)}`;
}

function twoDigits(value: number): string {
  return value < 10 ? `0${value}` : String(value);
}
