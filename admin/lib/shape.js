/**
 * Turns the answers of the metrics API into the page's one answer. Everything in it that a visitor's browser
 * wrote (paths, referring hosts, campaign names) is passed on as the text it is, only cut short: the page puts
 * it on the screen as text and never as markup.
 */
import { GUIDE_PAGES, TOOL_PAGES } from './pages.js';
import { BREAKDOWNS, iso } from './questions.js';
import { dateIn, HOUR } from './time.js';

/** @typedef {{ visitors: number, views: number }} Counts */
/** @typedef {Counts & { from: string, to: string }} Total */
/** @typedef {Total & { before: Total | null }} Compared */
/** @typedef {Counts & { at: string }} Column */
/** @typedef {Counts & { value: string | null }} Row */
/** @typedef {Counts & { path: string, name: string | null, group: 'tools' | 'guides' | 'other' }} PageRow */
/** @typedef {{ rows: Row[], more: boolean }} List */
/**
 * Why a snapshot is shown although there is a token: see stats.js.
 * @typedef {{ code: string, message: string, retryAfterSeconds?: number, upstream?: import('./metrics-api.js').Refusal }} NotLive
 */
/**
 * @typedef {{
 *   mode: 'live' | 'snapshot', generatedAt: string, timeZone: string, part: 'live', notLive?: NotLive,
 *   totals: { live: Total },
 *   series: { minutes: Column[] },
 * }} LiveStats
 */
/**
 * @typedef {{
 *   mode: 'live' | 'snapshot', generatedAt: string, timeZone: string, part: 'all', notLive?: NotLive,
 *   totals: { live: Total, today: Compared, week: Compared, month: Compared },
 *   series: { days: Column[], hours: Column[], minutes: Column[] },
 *   pages: { rows: PageRow[], more: boolean },
 *   sources: List, campaigns: List, countries: List, devices: List, browsers: List, systems: List,
 * }} Stats
 */

/** A name in the answer is cut at this many characters, which is more than any address of the site has. */
const LONGEST = 300;

/** @param {unknown} value */
const count = (value) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.round(value) : 0);

/** The API gives null for the visitors of a stretch without any. */
/** @param {any} values @returns {Counts} */
const counts = (values) => ({ visitors: count(values?.visitors), views: count(values?.views) });

/** A question without grouping has one row for the whole of it, and none when nothing was counted. */
/** @param {any} answer */
const sum = (answer) => counts(answer?.summary?.[0]?.values);

/** @param {{ start: number, end: number }} window @param {Counts} of @returns {Total} */
const total = ({ start, end }, of) => ({ from: iso(start), to: iso(end), ...of });

/**
 * One column for every stretch that the chart shows, also those the answer says nothing of.
 * @param {any} answer
 * @param {number[]} starts
 * @param {(ms: number) => unknown} [key] what tells one column from another
 * @returns {Column[]}
 */
function columns(answer, starts, key = (ms) => ms) {
  const given = new Map((answer?.series ?? []).map((/** @type {any} */ point) => [key(Date.parse(point.timestamp)), point.values]));
  return starts.map((start) => ({ at: iso(start), ...counts(given.get(key(start))) }));
}

/** Most visitors first, then most page views, then by name, so that the order stays from one refresh to the next. */
/** @param {Counts & { value?: string | null, path?: string }} a @param {Counts & { value?: string | null, path?: string }} b */
const order = (a, b) => b.visitors - a.visitors || b.views - a.views || String(a.value ?? a.path).localeCompare(String(b.value ?? b.path));

/** @param {any} answer @param {string} dimension @returns {List} */
function list(answer, dimension) {
  const rows = (answer?.summary ?? []).map((/** @type {any} */ row) => {
    const value = row.dimensions?.[dimension];
    // Both null and "" mean none: a direct visit, no campaign.
    return { value: typeof value === 'string' && value !== '' ? value.slice(0, LONGEST) : null, ...counts(row.values) };
  });
  return { rows: rows.sort(order), more: answer?.pagination?.hasMore === true };
}

/** What each address of the site is called. An address the site has none for is counted as its "404" page. */
/** @type {Map<string, { name: string, group: PageRow['group'] }>} */
const NAMES = new Map();
NAMES.set('/', { name: 'Home', group: 'other' }).set('/404/', { name: 'Addresses that do not exist', group: 'other' });
for (const { path, name } of TOOL_PAGES) NAMES.set(path, { name, group: 'tools' });
for (const { path, name } of GUIDE_PAGES) NAMES.set(path, { name, group: 'guides' });

/** @param {any} answer @returns {{ rows: PageRow[], more: boolean }} */
function pages(answer) {
  const { rows, more } = list(answer, BREAKDOWNS.pages.dimension);
  /** @type {Map<string, PageRow>} */
  const byPath = new Map();
  for (const { value, visitors, views } of rows) {
    // The API names a page without the slash that the site's own addresses end with. The slash is put back to
    // find the page's name; the address itself is shown as it came.
    const slashed = value === null ? '' : `${value}/`.replace(/\/+$/, '/');
    const { name, group } = NAMES.get(slashed) ?? { name: null, group: /** @type {PageRow['group']} */ ('other') };
    const key = NAMES.has(slashed) ? slashed : (value ?? '');
    const before = byPath.get(key);
    byPath.set(key, {
      path: before?.path ?? value ?? '(no address)',
      name,
      group,
      visitors: visitors + (before?.visitors ?? 0),
      views: views + (before?.views ?? 0),
    });
  }
  return { rows: [...byPath.values()].sort(order), more };
}

/**
 * The page's answer, without its mode, from the answers to `questions(part, w)`.
 * @param {'all' | 'live'} part
 * @param {ReturnType<typeof import('./questions.js').windows>} w
 * @param {Record<string, any>} answers
 */
export function shape(part, w, answers) {
  const head = { generatedAt: iso(w.now), timeZone: w.zone };
  const live = total(w.live, sum(answers.live));
  const minutes = columns(answers.minutes, w.columns.minutes);
  if (part === 'live') return { ...head, part, totals: { live }, series: { minutes } };

  // By the date in the middle of each column: where the clocks move at midnight, the API and this code need not
  // agree on the very moment that a day starts.
  const days = columns(answers.days, w.columns.days, (ms) => dateIn(ms + 12 * HOUR, w.zone));
  const { visitors, views } = days[days.length - 1];
  return {
    ...head,
    part,
    totals: {
      live,
      today: { ...total(w.today, { visitors, views }), before: total(w.yesterday, sum(answers.yesterday)) },
      week: { ...total(w.week, sum(answers.week)), before: total(w.weekBefore, sum(answers.weekBefore)) },
      // Nothing to compare with: the host hands out the latest 31 days and no more.
      month: { ...total(w.month, sum(answers.days)), before: null },
    },
    series: { days, hours: columns(answers.hours, w.columns.hours), minutes },
    pages: pages(answers.pages),
    sources: list(answers.sources, BREAKDOWNS.sources.dimension),
    campaigns: list(answers.campaigns, BREAKDOWNS.campaigns.dimension),
    countries: list(answers.countries, BREAKDOWNS.countries.dimension),
    devices: list(answers.devices, BREAKDOWNS.devices.dimension),
    browsers: list(answers.browsers, BREAKDOWNS.browsers.dimension),
    systems: list(answers.systems, BREAKDOWNS.systems.dimension),
  };
}

/**
 * Whether `value` is a whole answer for the whole page, as a snapshot has to be.
 * @param {any} value
 * @returns {value is Stats}
 */
export function isWhole(value) {
  const has = (/** @type {unknown} */ v) => typeof v === 'object' && v !== null;
  return (
    value?.mode === 'snapshot' &&
    value.part === 'all' &&
    !Number.isNaN(Date.parse(value.generatedAt)) &&
    typeof value.timeZone === 'string' &&
    ['live', 'today', 'week', 'month'].every((name) => has(value.totals?.[name])) &&
    ['days', 'hours', 'minutes'].every((name) => Array.isArray(value.series?.[name])) &&
    Object.keys(BREAKDOWNS).every((name) => Array.isArray(value[name]?.rows))
  );
}
