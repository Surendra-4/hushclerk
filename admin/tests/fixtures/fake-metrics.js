/**
 * A stand-in for Vercel's metrics API: it counts a list of made-up page views as the real one counts real ones,
 * with the same shapes of answer and the same two refusals that were met while building (a time range with a
 * fraction of a second, a key it does not know). The unit tests and scripts/dev-server.mjs ask it.
 */
import { dateIn, startOfDay } from '../../lib/time.js';

/**
 * @typedef {{
 *   at: number, visitor: string, requestPath: string, referrerHostname: string, utmSource: string | null,
 *   country: string, deviceType: string, osName: string, browserName: string,
 * }} View
 */

const KNOWN = ['scope', 'metrics', 'outputs', 'timeRange', 'bucketSeconds', 'calendarBucket', 'groupBy', 'orderBy', 'rowLimit'];

/** @param {View[]} views */
const counted = (views) => ({ views: views.length, visitors: views.length === 0 ? null : new Set(views.map((v) => v.visitor)).size });

/** @param {View[]} all @param {any} body @returns {{ status: number, body: any }} */
export function answer(all, body) {
  const unknown = Object.keys(body).find((key) => !KNOWN.includes(key));
  const start = Date.parse(body.timeRange?.start);
  const end = Date.parse(body.timeRange?.end);
  if (unknown) return { status: 400, body: { error: { code: 'invalid_request', message: `Unrecognized key: "${unknown}"` } } };
  if (!(start < end) || start % 1000 !== 0 || end % 1000 !== 0) {
    return { status: 400, body: { error: { code: 'invalid_request', message: 'timeRange: whole-second time ranges' } } };
  }
  const inside = all.filter((view) => view.at >= start && view.at < end);
  const summary = inside.length === 0 ? [] : [{ dimensions: {}, values: counted(inside) }];

  if (body.groupBy) {
    const [dimension] = body.groupBy;
    const groups = Map.groupBy(inside, (view) => view[/** @type {keyof View} */ (dimension)]);
    const rows = [...groups].map(([value, views]) => ({ dimensions: { [dimension]: value }, values: counted(views) }));
    rows.sort((a, b) => (b.values.visitors ?? 0) - (a.values.visitors ?? 0) || b.values.views - a.values.views);
    return { status: 200, body: { summary: rows.slice(0, body.rowLimit), pagination: { hasMore: rows.length > body.rowLimit, nextCursor: null } } };
  }

  if (body.bucketSeconds || body.calendarBucket) {
    // With nothing to count, the real one sends neither columns nor a total.
    if (inside.length === 0) return { status: 200, body: { series: [], summary: [] } };
    const zone = body.calendarBucket?.timezone;
    const size = (body.bucketSeconds ?? 0) * 1000;
    const startOf = (/** @type {number} */ ms) => (zone ? startOfDay(dateIn(ms, zone), zone) : Math.floor(ms / size) * size);
    const byStart = Map.groupBy(inside, (view) => startOf(view.at));
    /** @type {{ timestamp: string, dimensions: object, values: { views: number | null, visitors: number | null } }[]} */
    const series = [];
    for (let at = startOf(start); at < end; at = zone ? startOf(at + 36 * 3_600_000) : at + size) {
      series.push({ timestamp: new Date(at).toISOString(), dimensions: {}, values: counted(byStart.get(at) ?? []) });
    }
    // Of the stretch that is still running and holds nothing yet, the real one gives null for both figures, where
    // an earlier empty one has 0 page views.
    const newest = series.at(-1);
    if (newest && !byStart.has(startOf(end - 1))) newest.values = { views: null, visitors: null };
    return { status: 200, body: { series, summary } };
  }

  return { status: 200, body: { summary, pagination: { hasMore: false, nextCursor: null } } };
}

/**
 * `fetch` as the metrics API would answer it. `asked` collects the requests, for a test that wants to see them.
 * @param {() => View[]} views
 * @param {{ url: string, init: any }[]} [asked]
 * @returns {typeof globalThis.fetch}
 */
export function fakeMetrics(views, asked = []) {
  return async (url, init) => {
    asked.push({ url: String(url), init });
    const said = answer(views(), JSON.parse(String(init?.body)));
    return new Response(JSON.stringify(said.body), { status: said.status, headers: { 'Content-Type': 'application/json' } });
  };
}

/** The same numbers on every run. */
function random(seed = 1) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MINUTE = 60_000;
const DAY = 86_400_000;

/** @param {Partial<View> & { at: number, visitor: string }} view @returns {View} */
const view = (view) => ({
  requestPath: '/batch-replace',
  referrerHostname: '',
  utmSource: null,
  country: 'IN',
  deviceType: 'desktop',
  osName: 'Mac',
  browserName: 'Chrome',
  ...view,
});

/** A made-up quiet site: fourteen page views by nine visitors, one of them a few minutes ago. */
/** @param {number} now */
export const quiet = (now) => [
  view({ at: now - 3 * DAY, visitor: 'a', country: 'GB', osName: 'Windows', browserName: 'Edge' }),
  view({ at: now - 3 * DAY + MINUTE, visitor: 'a', country: 'GB', osName: 'Windows', browserName: 'Edge' }),
  view({ at: now - 3 * DAY + 2 * MINUTE, visitor: 'a', country: 'GB', osName: 'Windows', browserName: 'Edge', requestPath: '/pricing' }),
  view({ at: now - 3 * DAY + 3 * MINUTE, visitor: 'b', deviceType: 'mobile', osName: 'Android', browserName: 'Chrome Mobile', requestPath: '/payslip-splitter' }),
  view({ at: now - 3 * DAY + 4 * MINUTE, visitor: 'b', deviceType: 'mobile', osName: 'Android', browserName: 'Chrome Mobile', requestPath: '/payslip-splitter' }),
  view({ at: now - 3 * DAY + 5 * MINUTE, visitor: 'c', country: 'DE', osName: 'Windows', browserName: 'Firefox', requestPath: '/olm-converter' }),
  view({ at: now - 3 * DAY + 6 * MINUTE, visitor: 'd', country: 'GB', browserName: 'Safari', requestPath: '/access-to-excel' }),
  view({ at: now - 3 * DAY + 7 * MINUTE, visitor: 'd', country: 'GB', browserName: 'Safari', requestPath: '/about' }),
  view({ at: now - 3 * DAY + 8 * MINUTE, visitor: 'e', deviceType: 'mobile', osName: 'Android', browserName: 'Chrome Mobile', requestPath: '/' }),
  view({ at: now - 3 * DAY + 9 * MINUTE, visitor: 'i', country: 'US', osName: 'GNU/Linux', requestPath: '/xer-viewer', referrerHostname: 'www.google.com' }),
  view({ at: now - 44 * MINUTE, visitor: 'f', deviceType: 'mobile', osName: 'iOS', browserName: 'Mobile Safari', requestPath: '/msg-to-pdf' }),
  view({ at: now - 41 * MINUTE, visitor: 'g', osName: 'Windows', requestPath: '/terms' }),
  view({ at: now - 7 * MINUTE, visitor: 'h', country: 'AE', browserName: 'Safari' }),
  view({ at: now - 3 * MINUTE, visitor: 'h', country: 'AE', browserName: 'Safari', requestPath: '/pricing' }),
];

/** An address so long that it has to wrap in any column. */
export const LONG_PATH = `/a-very-long-address-that-somebody-made-up-${'and-went-on-'.repeat(12)}to-the-end`;

const PATHS = [
  '/', '/batch-replace', '/access-to-excel', '/olm-converter', '/mbox-viewer', '/mbox-to-pdf', '/msg-to-pdf', '/xer-viewer',
  '/payslip-splitter', '/compare-xer-files', '/replace-from-excel-list', '/change-company-name', '/tally-payslip-password',
  '/pricing', '/privacy', '/about', '/terms', '/404', LONG_PATH,
];
const COUNTRIES = ['IN', 'US', 'GB', 'DE', 'FR', 'CN', 'AE', 'SG', 'AU', 'CA', 'NL', 'ES', 'IT', 'BR', 'JP', 'PL', 'SE', 'IE', 'ZA', 'PH', 'NG', 'KE', 'NZ'];
const REFERRERS = ['', '', '', 'www.google.com', 'www.bing.com', 'duckduckgo.com', 'chatgpt.com', 'news.ycombinator.com', 'github.com', 'a-referring-site-with-a-long-name.example.co.uk'];
const BROWSERS = ['Chrome', 'Chrome Mobile', 'Edge', 'Safari', 'Mobile Safari', 'Firefox', 'Samsung Internet'];
const SYSTEMS = ['Windows', 'Mac', 'Android', 'iOS', 'GNU/Linux', 'Chrome OS'];

/** A month with a lot of traffic: thousands of views, 23 countries, campaigns, long names. */
/** @param {number} now */
export function busy(now) {
  const next = random(7);
  const pick = (/** @type {string[]} */ list) => list[Math.floor(next() ** 1.8 * list.length)];
  /** @type {View[]} */
  const views = [];
  for (let n = 0; n < 9000; n++) {
    // More of them lately, so that the last hour has some.
    const at = now - Math.floor(n % 10 === 0 ? next() * 70 * MINUTE : next() ** 1.4 * 30 * DAY);
    const visitor = `${Math.floor(at / DAY)}-${Math.floor(next() * 260)}`;
    views.push(
      view({
        at,
        visitor,
        requestPath: pick(PATHS),
        referrerHostname: pick(REFERRERS),
        utmSource: next() < 0.06 ? pick(['newsletter', 'linkedin', 'x']) : null,
        country: pick(COUNTRIES),
        deviceType: pick(['desktop', 'mobile', 'tablet']),
        osName: pick(SYSTEMS),
        browserName: pick(BROWSERS),
      }),
    );
  }
  return views;
}

/** What a stranger's browser could send as the things it writes itself. */
export const HOSTILE = {
  path: '/<img src=x onerror=alert(1)>',
  referrer: '<script>alert(2)</script>',
  campaign: '"><svg onload=alert(3)>',
  browser: '<b onmouseover=alert(4)>bold</b>',
  system: '<iframe src=javascript:alert(5)>',
  device: '<a href=javascript:alert(6)>x</a>',
  country: '<u>',
};

/** @param {number} now */
export const hostile = (now) => [
  ...quiet(now),
  view({
    at: now - 5 * MINUTE,
    visitor: 'z',
    requestPath: HOSTILE.path,
    referrerHostname: HOSTILE.referrer,
    utmSource: HOSTILE.campaign,
    browserName: HOSTILE.browser,
    osName: HOSTILE.system,
    deviceType: HOSTILE.device,
    country: HOSTILE.country,
  }),
];
