/**
 * What is asked of Vercel's metrics API, in the shape its request takes. The function asks with the token and the
 * snapshot script through the signed-in command-line tool: both ask exactly this.
 */
import { METRIC, PROJECT_ID, TEAM_ID } from './config.js';
import { addDays, dateIn, HOUR, MINUTE, startOfDay } from './time.js';

export const DAYS = 30;
export const HOURS = 24;
export const MINUTES = 60;
/** "Live now" counts the visitors of this many minutes. */
export const LIVE_MINUTES = 30;

/** Each list of the page: the field of a page view it is grouped by, and how many rows are asked for. */
export const BREAKDOWNS = {
  pages: { dimension: 'requestPath', rows: 100 },
  sources: { dimension: 'referrerHostname', rows: 50 },
  campaigns: { dimension: 'utmSource', rows: 50 },
  countries: { dimension: 'country', rows: 300 },
  devices: { dimension: 'deviceType', rows: 20 },
  browsers: { dimension: 'browserName', rows: 30 },
  systems: { dimension: 'osName', rows: 30 },
};

/** @param {number} ms */
export const iso = (ms) => new Date(ms).toISOString();

/**
 * The stretches of time the figures are about, seen from the moment `at`.
 * @param {number} at
 * @param {string} zone
 */
export function windows(at, zone) {
  // The API takes whole seconds only for these figures, and answers 400 to a time range with a fraction.
  const now = Math.floor(at / 1000) * 1000;
  const today = dateIn(now, zone);
  const dayStarts = Array.from({ length: DAYS }, (_, back) => startOfDay(addDays(today, back - DAYS + 1), zone));
  const todayStart = dayStarts[DAYS - 1];
  const weekStart = dayStarts[DAYS - 7];
  const minuteNow = Math.floor(now / MINUTE) * MINUTE;
  const hourNow = Math.floor(now / HOUR) * HOUR;
  // A stretch of the past that is as long as the one so far, so that half a day is compared with half a day. The
  // API takes no empty stretch, which one would be in the first moment after midnight.
  const soFar = (/** @type {number} */ start, /** @type {number} */ since) => ({ start, end: start + Math.max(now - since, MINUTE) });
  return {
    zone,
    now,
    live: { start: now - LIVE_MINUTES * MINUTE, end: now },
    today: { start: todayStart, end: now },
    yesterday: soFar(dayStarts[DAYS - 2], todayStart),
    week: { start: weekStart, end: now },
    weekBefore: soFar(startOfDay(addDays(today, -13), zone), weekStart),
    month: { start: dayStarts[0], end: now },
    /** Where each column of the three charts starts. */
    columns: {
      days: dayStarts,
      hours: Array.from({ length: HOURS }, (_, i) => hourNow - (HOURS - 1 - i) * HOUR),
      minutes: Array.from({ length: MINUTES }, (_, i) => minuteNow - (MINUTES - 1 - i) * MINUTE),
    },
  };
}

/**
 * @param {{ start: number, end: number }} window
 * @param {Record<string, unknown>} [more]
 */
function question({ start, end }, more = {}) {
  return {
    scope: { ownerId: TEAM_ID, projectIds: [PROJECT_ID] },
    metrics: {
      views: { metric: METRIC, aggregation: 'count' },
      // The id is a code that lasts a day, so a visitor who comes back on another day counts again.
      visitors: { metric: METRIC, aggregation: 'unique', dimensions: ['visitorId'] },
    },
    outputs: ['views', 'visitors'],
    timeRange: { start: iso(start), end: iso(end) },
    ...more,
  };
}

/**
 * The questions for the whole page, or, with "live", for the two parts that it asks about every half minute.
 * @param {'all' | 'live'} part
 * @param {ReturnType<typeof windows>} w
 * @returns {Record<string, ReturnType<typeof question>>}
 */
export function questions(part, w) {
  const live = {
    live: question(w.live),
    minutes: question({ start: w.columns.minutes[0], end: w.now }, { bucketSeconds: 60 }),
  };
  if (part === 'live') return live;
  const lists = Object.entries(BREAKDOWNS).map(([name, { dimension, rows }]) => [
    name,
    question(w.month, {
      groupBy: [dimension],
      orderBy: [
        { metric: 'visitors', direction: 'desc' },
        { metric: 'views', direction: 'desc' },
      ],
      rowLimit: rows,
    }),
  ]);
  return {
    ...live,
    // Days as the reader's zone has them. Its total is that of the 30 days, and its last column is today.
    days: question(w.month, { calendarBucket: { unit: 'day', count: 1, timezone: w.zone } }),
    hours: question({ start: w.columns.hours[0], end: w.now }, { bucketSeconds: 3600 }),
    yesterday: question(w.yesterday),
    week: question(w.week),
    weekBefore: question(w.weekBefore),
    ...Object.fromEntries(lists),
  };
}
