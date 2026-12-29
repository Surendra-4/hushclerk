/** Numbers, dates and the few sentences that are put together from figures. Nothing here touches the page. */

const numbers = new Intl.NumberFormat('en-GB');

/** @param {number} n */
export const number = (n) => numbers.format(n);

/** @param {number} n @param {string} one @param {string} [many] */
export const plural = (n, one, many = `${one}s`) => `${number(n)} ${n === 1 ? one : many}`;

/** A share of a whole, in whole percent. "0%" is said of nothing alone and "100%" of the whole alone. */
/** @param {number} part @param {number} whole */
export function percent(part, whole) {
  if (whole <= 0 || part <= 0) return '0%';
  if (part >= whole) return '100%';
  const share = Math.round((part / whole) * 100);
  return share === 0 ? 'under 1%' : share === 100 ? 'over 99%' : `${share}%`;
}

/** The database's older name for the owner's zone, which browsers still report. */
/** @param {string} zone */
export const zoneName = (zone) => (zone === 'Asia/Calcutta' ? 'Asia/Kolkata' : zone);

/**
 * The difference from the stretch before, in words. A share is added only where there was enough before for one
 * to mean something.
 * @param {number} now
 * @param {number} before
 * @param {string} against "yesterday by this time", "the 7 days before"
 */
export function change(now, before, against) {
  const more = now - before;
  if (more === 0) return `As many as ${against}`;
  const share = before >= 10 ? ` (${more > 0 ? '+' : '−'}${Math.round((Math.abs(more) / before) * 100)}%)` : '';
  return `${number(Math.abs(more))} ${more > 0 ? 'more' : 'fewer'} than ${against}${share}`;
}

/** @type {Map<string, Intl.DateTimeFormat>} */
const formats = new Map();

/**
 * @param {string} iso
 * @param {string | undefined} zone the reader's own where none is given
 * @param {Intl.DateTimeFormatOptions} options
 */
function when(iso, zone, options) {
  const key = `${zone} ${JSON.stringify(options)}`;
  let format = formats.get(key);
  if (!format) formats.set(key, (format = new Intl.DateTimeFormat('en-GB', { ...options, timeZone: zone })));
  return format.format(new Date(iso));
}

const CLOCK = /** @type {const} */ ({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** @param {string} iso @param {string} [zone] "04:05" */
export const clock = (iso, zone) => when(iso, zone, CLOCK);

/** @param {string} iso @param {string} [zone] "04:05:09" */
export const clockToTheSecond = (iso, zone) => when(iso, zone, { ...CLOCK, second: '2-digit' });

/** @param {string} iso @param {string} [zone] "29 Dec" */
export const day = (iso, zone) => when(iso, zone, { day: 'numeric', month: 'short' });

/** @param {string} iso @param {string} [zone] "Tue 29 Dec" */
export const weekday = (iso, zone) => `${when(iso, zone, { weekday: 'short' })} ${day(iso, zone)}`;

/** @param {string} iso @param {string} [zone] "29 Dec, 04:05" */
export const dayAndClock = (iso, zone) => `${day(iso, zone)}, ${clock(iso, zone)}`;

/** A time of the reader's day, with its date once that day is not today: "04:05", and later "29 Dec, 04:05". */
/** @param {string} iso @param {(iso: string) => string} time @param {number} [now] */
export const stampTime = (iso, time, now = Date.now()) => (day(iso) === day(new Date(now).toISOString()) ? time(iso) : `${day(iso)}, ${time(iso)}`);

/** @param {string} iso @param {string} zone "29 December 2026 at 04:05" */
export const fullMoment = (iso, zone) => `${when(iso, zone, { day: 'numeric', month: 'long', year: 'numeric' })} at ${clock(iso, zone)}`;

/** @type {Intl.DisplayNames | undefined} */
let regions;

/** The country of a two-letter code, or the code itself where it names none. */
/** @param {string | null} code */
export function country(code) {
  if (code === null) return 'Not known';
  try {
    regions ??= new Intl.DisplayNames(['en-GB'], { type: 'region' });
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}

/** @param {string | null} kind "desktop", "mobile" or "tablet" as the API has them */
export const device = (kind) => (kind === null ? 'Not known' : kind.charAt(0).toUpperCase() + kind.slice(1));

/**
 * Where a value scale has its lines: whole numbers, no more than five of them above zero, at round steps.
 * @param {number} highest
 */
export function ticks(highest) {
  const top = Math.max(highest, 1);
  const rough = top / 4;
  const power = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  const step = Math.max(1, ([1, 2, 5, 10].find((m) => m * power >= rough) ?? 10) * power);
  return Array.from({ length: Math.ceil(top / step) + 1 }, (_, i) => i * step);
}

/** @param {number} n for the labels of a value scale, which get short above ten thousand */
export const short = (n) => (n < 10_000 ? number(n) : new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n));
