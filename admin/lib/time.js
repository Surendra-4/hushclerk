/** Days as the reader's time zone has them. A "date" here is the text YYYY-MM-DD. */
import { DEFAULT_ZONE } from './config.js';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

/** @type {Map<string, Intl.DateTimeFormat>} */
const formats = new Map();

/** @param {string} zone */
function formatOf(zone) {
  let format = formats.get(zone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' });
    formats.set(zone, format);
  }
  return format;
}

/** Engines differ in which of two names they give India's zone: the present one is used. */
const PRESENT = /** @type {Record<string, string>} */ ({ 'Asia/Calcutta': 'Asia/Kolkata' });

/**
 * The zone that was asked for, under the one name this code uses for it, if there is such a zone, and otherwise
 * the owner's. One name for however it was written, so that each zone is asked about and kept once.
 * @param {unknown} asked
 * @returns {string}
 */
export function validZone(asked) {
  // The shape of a name in the time zone database, which also keeps out offsets such as "+05:30".
  if (typeof asked !== 'string' || asked.length > 64 || !/^[A-Za-z][\w+-]*(?:\/[\w+-]+)*$/.test(asked)) return DEFAULT_ZONE;
  try {
    const name = new Intl.DateTimeFormat('en-US', { timeZone: asked }).resolvedOptions().timeZone;
    return PRESENT[name] ?? name;
  } catch {
    return DEFAULT_ZONE;
  }
}

/**
 * The date it is in `zone` at the moment `ms`.
 * @param {number} ms
 * @param {string} zone
 */
export function dateIn(ms, zone) {
  const parts = Object.fromEntries(formatOf(zone).formatToParts(ms).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/**
 * The date `days` after `date`, or before it for a negative number.
 * @param {string} date
 * @param {number} days
 */
export function addDays(date, days) {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/**
 * The first moment of `date` in `zone`. Searched for, not worked out from an offset, so that a day whose clocks
 * were moved at midnight still starts where the zone says it does.
 * @param {string} date
 * @param {string} zone
 */
export function startOfDay(date, zone) {
  const [year, month, day] = date.split('-').map(Number);
  // No zone is as much as 18 hours from UTC.
  let before = (Date.UTC(year, month - 1, day) - 18 * HOUR) / MINUTE;
  let from = (Date.UTC(year, month - 1, day) + 18 * HOUR) / MINUTE;
  while (from - before > 1) {
    const middle = Math.floor((before + from) / 2);
    if (dateIn(middle * MINUTE, zone) < date) before = middle;
    else from = middle;
  }
  return from * MINUTE;
}
