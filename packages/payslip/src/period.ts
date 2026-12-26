import type { PayPeriod } from './api';

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A month by its name or its short form, as one capturing group. */
export const MONTH =
  '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const YEAR = '((?:19|20)\\d{2})';
const NOT_IN_WORD = '(?<![\\p{L}\\p{N}])';
/** Neither inside a word or number, nor the start of a longer date such as "2026-11-30". */
const ENDS_HERE = '(?![\\p{L}\\p{N}]|[./-]\\d)';

/**
 * "November 2026", "Nov-2026", "NOV2026"; a two-digit year only behind a mark, since "Nov 26"
 * is as likely the 26th: "Nov-26", "Nov'26".
 */
const NAMED = new RegExp(`${NOT_IN_WORD}${MONTH}\\.?(?:[\\s,/-]*${YEAR}|\\s*['’/-]\\s*(\\d{2}))${ENDS_HERE}`, 'giu');
/** A day in front makes it a date (of joining, of payment), which says nothing about the period. */
const DAY_BEFORE = /(?:^|[^\p{L}\p{N}])\d{1,2}(?:st|nd|rd|th)?[\s./-]{0,3}$/iu;
/** "11/2026", "11-2026", but not the tail of "30/11/2026". */
const MONTH_YEAR = new RegExp(`(?<![\\p{L}\\p{N}./-])(0?[1-9]|1[0-2])\\s?[/-]\\s?${YEAR}${ENDS_HERE}`, 'gu');
/** "2026-11", but not the head of "2026-11-30". */
const YEAR_MONTH = new RegExp(`(?<![\\p{L}\\p{N}./-])${YEAR}\\s?[/-]\\s?(0[1-9]|1[0-2])${ENDS_HERE}`, 'gu');

interface Sighting {
  year: number;
  month: number;
  /** Pages that spell the month out, which is the form a payslip's heading takes. */
  named: number;
  /** Pages that give it in figures only. */
  numeric: number;
}

/**
 * The pay period the first pages name: the month and year that most of them spell out, or failing
 * that give in figures. Null when they name none.
 */
export function suggestPeriod(firstPages: readonly string[]): PayPeriod | null {
  const sightings = new Map<number, Sighting>();
  const see = (year: number, month: number): Sighting => {
    const key = year * 12 + month;
    let sighting = sightings.get(key);
    if (sighting === undefined) sightings.set(key, (sighting = { year, month, named: 0, numeric: 0 }));
    return sighting;
  };

  for (const text of firstPages) {
    const named = new Set<Sighting>();
    for (const match of text.matchAll(NAMED)) {
      if (DAY_BEFORE.test(text.slice(Math.max(0, match.index - 8), match.index))) continue;
      const month = SHORT_MONTHS.findIndex((short) => match[1].toLowerCase().startsWith(short.toLowerCase())) + 1;
      named.add(see(match[2] !== undefined ? Number(match[2]) : 2000 + Number(match[3]), month));
    }
    const numeric = new Set<Sighting>();
    for (const match of text.matchAll(MONTH_YEAR)) numeric.add(see(Number(match[2]), Number(match[1])));
    for (const match of text.matchAll(YEAR_MONTH)) numeric.add(see(Number(match[1]), Number(match[2])));
    for (const sighting of named) sighting.named++;
    for (const sighting of numeric) sighting.numeric++;
  }

  // A Map keeps insertion order, so among equals the period seen first wins.
  let best: Sighting | undefined;
  for (const sighting of sightings.values()) {
    if (
      best === undefined ||
      sighting.named > best.named ||
      (sighting.named === best.named && sighting.numeric > best.numeric)
    ) {
      best = sighting;
    }
  }
  if (best === undefined) return null;
  return { year: best.year, month: best.month, label: `${SHORT_MONTHS[best.month - 1]}${best.year}` };
}
