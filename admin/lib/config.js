/** What the admin page asks about, and where. None of it is a secret: without a token these names open nothing. */

/** The owner's team on Vercel, which owns both the public site and this page. */
export const TEAM_ID = 'team_5b8hgqVuNiPpqYtlWwTly19A';
/** The Vercel project of the public site, whose page views are shown. */
export const PROJECT_ID = 'prj_SHbJxkHbfilzt4nT7fErBa7P8QIM';
/** The one metric the page asks for: the request-level ones hold more than the privacy page tells visitors about. */
export const METRIC = 'vercel.analytics.page_view.count';
export const METRICS_PATH = `/v1/observability/metrics?teamId=${TEAM_ID}`;
export const METRICS_URL = `https://api.vercel.com${METRICS_PATH}`;
/** The public site: the same address as `LIVE` in ops/src/address.ts, and a test holds the two together. */
export const SITE = 'https://hushclerk.vercel.app';
/** The zone "today" goes by where the question names none that there is. The owner is in India. */
export const DEFAULT_ZONE = 'Asia/Kolkata';
