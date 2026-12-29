/** Asks all the questions of one part of the page, a few at a time, and shapes what comes back. */
import { questions, windows } from './questions.js';
import { shape } from './shape.js';

/** More at once, and Vercel may refuse some of them (`query_concurrency_limit`). */
export const AT_ONCE = 5;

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
      answers[name] = await ask(body).catch((error) => {
        // One question without an answer spoils the whole, so no further one is asked.
        failed = true;
        throw error;
      });
    }
  };
  await Promise.all(Array.from({ length: atOnce }, work));
  return shape(part, w, answers);
}
