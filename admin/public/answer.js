/**
 * Whether an answer of /api/stats is one the page can show. One that is not is a failed ask and changes nothing:
 * without this, an answer with a part missing or of another shape would leave the page half filled.
 */

const FIGURES = ['today', 'week', 'month'];
const LISTS = ['pages', 'sources', 'campaigns', 'countries', 'devices', 'browsers', 'systems'];

/** @param {unknown} text */
const moment = (text) => typeof text === 'string' && !Number.isNaN(Date.parse(text));
/** @param {any} of */
const figures = (of) => typeof of?.visitors === 'number' && typeof of?.views === 'number';
/** @param {unknown} list */
const columns = (list) => Array.isArray(list) && list.every((column) => figures(column) && moment(column.at));

/** @param {unknown} zone */
function named(zone) {
  if (typeof zone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** @param {any} body @param {'all' | 'live'} part */
export function isAnswer(body, part) {
  if (body?.mode !== 'live' && body?.mode !== 'snapshot') return false;
  if (!moment(body.generatedAt) || !named(body.timeZone)) return false;
  if (body.notLive !== undefined && typeof body.notLive?.message !== 'string') return false;
  if (!figures(body.totals?.live) || !columns(body.series?.minutes)) return false;
  if (part === 'live') return true;
  return (
    FIGURES.every((name) => figures(body.totals[name])) &&
    columns(body.series.days) &&
    columns(body.series.hours) &&
    LISTS.every((name) => Array.isArray(body[name]?.rows) && body[name].rows.every(figures))
  );
}
