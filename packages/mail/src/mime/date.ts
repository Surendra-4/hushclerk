const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** Offsets in minutes of the zone names RFC 5322 4.3 still expects a reader to know. */
const ZONE_NAMES = new Map([
  ['est', -300],
  ['edt', -240],
  ['cst', -360],
  ['cdt', -300],
  ['mst', -420],
  ['mdt', -360],
  ['pst', -480],
  ['pdt', -420],
]);

/**
 * Reads the date of a `Date` or `Received` header. Tokens are recognised by shape rather than
 * by position, because real mail swaps them freely ("Mar 5 2024", a time without seconds, a
 * zone as "+0100 (CET)", "GMT" or nothing at all). A date without a zone is read as UTC.
 *
 * Hand-written on purpose: `new Date(string)` accepts a different set of these forms in every
 * browser engine.
 */
export function parseMailDate(value: string): Date | null {
  let day = -1;
  let month = -1;
  let year = -1;
  let time: RegExpExecArray | null = null;
  let offset = 0;

  for (const token of value.replace(/\([^()]*\)/g, ' ').split(/[\s,]+/)) {
    if (token === '') continue;
    const clock = /^(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?$/.exec(token);
    const zone = /^([+-])(\d{2}):?(\d{2})$/.exec(token);
    if (clock !== null) {
      time ??= clock;
    } else if (zone !== null) {
      offset = (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3]));
    } else if (/^\d+$/.test(token)) {
      // A one- or two-digit number is the day until a day has been seen, then a short year.
      if (token.length <= 2 && day < 0) day = Number(token);
      else if (year < 0) year = expandYear(token);
    } else {
      const name = token.toLowerCase();
      const monthIndex = MONTHS.indexOf(name.slice(0, 3));
      if (monthIndex >= 0 && month < 0) month = monthIndex;
      else offset = ZONE_NAMES.get(name) ?? offset;
    }
  }

  const hours = time === null ? 0 : Number(time[1]);
  const minutes = time === null ? 0 : Number(time[2]);
  const seconds = time?.[3] === undefined ? 0 : Number(time[3]);
  // RFC 5322 3.3 has no year before 1900, and Date.UTC would read a year below 100 as 19xx.
  if (month < 0 || year < 1900 || hours > 23 || minutes > 59 || seconds > 60) return null;
  if (new Date(Date.UTC(year, month, day)).getUTCDate() !== day) return null;

  return new Date(Date.UTC(year, month, day, hours, minutes, seconds) - offset * 60_000);
}

/** RFC 5322 4.3: two-digit years below 50 are 20xx, other two- and three-digit years count from 1900. */
function expandYear(digits: string): number {
  const year = Number(digits);
  if (digits.length > 3) return year;
  return digits.length === 2 && year < 50 ? 2000 + year : 1900 + year;
}
