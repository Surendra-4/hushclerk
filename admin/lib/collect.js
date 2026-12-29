/** Asks all the questions of one part of the page, a few at a time, and shapes what comes back. */
import { MetricsError } from './metrics-api.js';
import { questions, windows } from './questions.js';
import { shape } from './shape.js';

/** More at once, and Vercel may refuse some of them (`query_concurrency_limit`). */
export const AT_ONCE = 5;

/** @param {any} value */
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A figure as the API gives it: a number, or null where there is nothing to count. Both figures are null in the
 * newest column of a series while that stretch has nothing yet.
 * @param {unknown} value
 */
const isFigure = (value) => value === null || typeof value === 'number';

/**
 * Whether `answer` has the shape that the API gives an answer to `body`. A list of rows, each with its figures,
 * and for a question with buckets a list of columns too. Anything else counts as no answer: shaped as one, it
 * would show a site that nobody has been to.
 * @param {Record<string, unknown>} body a question, as `questions()` makes them
 * @param {any} answer
 */
export function isAnswerTo(body, answer) {
  const rows = (/** @type {any} */ list, /** @type {(row: any) => boolean} */ more) =>
    Array.isArray(list) && list.every((row) => isObject(row?.values) && isFigure(row.values.views) && isFigure(row.values.visitors) && more(row));
  const grouped = (/** @type {any} */ row) => !body.groupBy || isObject(row.dimensions);
  const columns = !(body.bucketSeconds || body.calendarBucket) || rows(answer?.series, (column) => !Number.isNaN(Date.parse(column.timestamp)));
  return rows(answer?.summary, grouped) && columns;
}

/**
 * @param {{ part: 'all' | 'live', zone: string, now: number, ask: (body: object) => Promise<unknown>, atOnce?: number }} of
 */
export async function collect({ part, zone, now, ask, atOnce = AT_ONCE }) {
  const w = windows(now, zone);
  const waiting = Object.entries(questions(part, w));
  /** @type {Record<string, unknown>} */
  const answers = {};
  let failed = false;
  const work = async () => {
    for (let next = waiting.shift(); next && !failed; next = waiting.shift()) {
      const [name, body] = next;
      try {
        const answer = await ask(body);
        if (!isAnswerTo(body, answer)) throw new MetricsError('bad_answer');
        answers[name] = answer;
      } catch (error) {
        // One question without an answer spoils the whole, so no further one is asked.
        failed = true;
        throw error;
      }
    }
  };
  await Promise.all(Array.from({ length: atOnce }, work));
  return shape(part, w, answers);
}
