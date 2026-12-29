/**
 * GET /api/stats?tz=<IANA zone>[&part=live]: everything the page shows about visitors.
 *
 * With VERCEL_STATS_TOKEN it asks Vercel there and then ("live"). Without it, it hands out the figures that
 * scripts/snapshot.mjs took before the deployment ("snapshot"). Nothing has to be changed for one to follow
 * the other: the first deployment that has the variable answers live.
 *
 * With the token and no live answer, whatever the reason, it hands out the snapshot too, with `notLive` saying
 * why. Only where there is no whole snapshot either is the answer an error.
 *
 * Questions cost a share of the team's daily allowance, so one instance of the function has one queue for all of
 * them, gives an answer again for a while, and after a refusal leaves Vercel alone for as long as it asked, or,
 * for a refused token, for ten minutes.
 */
import { readFile } from 'node:fs/promises';
import { REFUSED_WAIT } from '../public/timing.js';
import { AT_ONCE, collect } from './collect.js';
import { addressOf, guarded, json } from './guard.js';
import { limiter } from './limit.js';
import { metricsApi, MetricsError } from './metrics-api.js';
import { isWhole } from './shape.js';
import { validZone } from './time.js';

const SNAPSHOT = new URL('../data/snapshot.json', import.meta.url);
/** An answer is given again for this long, so that a page that keeps asking costs few questions. */
const KEEP_FOR = 25_000;
/** For how many time zones answers are kept: the owner reads in one, now and then in another. */
const ZONES_KEPT = 4;

/** What the page says of an answer that did not come, by the code of the error. */
export const MESSAGES = {
  no_snapshot: 'No figures were taken when this page was published, and there is no access token yet.',
  token_refused: 'Vercel refused the access token.',
  rate_limited: 'Vercel is not answering more questions for now.',
  used_up: 'Vercel’s allowance of questions for today is used up.',
  timeout: 'Vercel took too long to answer.',
  unreachable: 'Vercel could not be reached.',
  refused: 'Vercel did not accept the question.',
  bad_answer: 'Vercel sent an answer that could not be read.',
};

/** @param {string | URL} [file] @returns {Promise<import('./shape.js').Stats | null>} */
export async function readSnapshot(file = SNAPSHOT) {
  try {
    const value = JSON.parse(await readFile(file, 'utf8'));
    return isWhole(value) ? value : null;
  } catch {
    return null;
  }
}

/** The two parts of a whole answer that the page asks for every half minute. */
/** @param {import('./shape.js').Stats} stats */
const liveOf = ({ mode, generatedAt, timeZone, totals, series }) => ({
  mode,
  generatedAt,
  timeZone,
  part: 'live',
  totals: { live: totals.live },
  series: { minutes: series.minutes },
});

/**
 * Why figures did not come, as the answer says it.
 * @param {keyof typeof MESSAGES} code
 * @param {{ retryAfter?: number, upstream?: import('./metrics-api.js').Refusal }} [more]
 */
const reason = (code, { retryAfter, upstream } = {}) => ({
  code,
  message: MESSAGES[code],
  ...(retryAfter && { retryAfterSeconds: retryAfter }),
  ...(upstream && { upstream }),
});

/** The status that the page's answer has for each way a question can fail. */
const STATUS = { token_refused: 502, rate_limited: 429, used_up: 429, timeout: 504, unreachable: 502, refused: 502, bad_answer: 502 };

/**
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   fetch?: typeof globalThis.fetch,
 *   now?: () => number,
 *   snapshot?: () => Promise<import('./shape.js').Stats | null>,
 *   keepFor?: number,
 *   patience?: number,
 *   allowHost?: (host: string) => boolean,
 * }} [of]
 */
export function statsHandler({ env = process.env, fetch = globalThis.fetch, now = Date.now, snapshot = readSnapshot, keepFor = KEEP_FOR, patience, allowHost } = {}) {
  /**
   * The answers that are being kept, by zone and then by part; the zone that was asked for longest ago is first.
   * @type {Map<string, Map<'all' | 'live', { until: number, answer: Promise<object> }>>}
   */
  const kept = new Map();
  /** Until when Vercel is left alone, and why: it asked to be, or it refused the token. */
  let held = {
    until: 0,
    code: /** @type {'rate_limited' | 'used_up' | 'token_refused'} */ ('rate_limited'),
    upstream: /** @type {import('./metrics-api.js').Refusal | undefined} */ (undefined),
  };
  const secondsLeft = () => Math.ceil((held.until - now()) / 1000);
  /** One queue for every question of this instance, whoever asks and for whichever zone. */
  const queued = limiter(AT_ONCE);

  /** One question, in its turn, and not at all where an answer in the meantime said to leave Vercel alone. */
  const asking = (/** @type {string} */ token) => {
    const ask = metricsApi({ token, fetch, patience, now });
    return (/** @type {object} */ body) =>
      queued(async () => {
        if (now() < held.until) throw new MetricsError(held.code, { retryAfter: secondsLeft(), upstream: held.upstream });
        try {
          return await ask(body);
        } catch (error) {
          if (error instanceof MetricsError) {
            const { code, retryAfter, upstream } = error;
            if (code === 'token_refused') held = { until: now() + REFUSED_WAIT, code, upstream };
            if (code === 'rate_limited' || code === 'used_up') held = { until: now() + (retryAfter ?? 60) * 1000, code, upstream };
          }
          throw error;
        }
      });
  };

  /** The figures that were taken before the deployment, whole or the part asked for. */
  const takenFor = async (/** @type {'all' | 'live'} */ part) => {
    const taken = await snapshot();
    return taken === null || part === 'all' ? taken : liveOf(taken);
  };

  /**
   * In place of live figures: the snapshot with the reason beside it, so that the page is never left empty while
   * there are figures to show. Without a whole snapshot, the reason alone.
   * @param {'all' | 'live'} part
   * @param {keyof typeof STATUS} code
   * @param {{ retryAfter?: number, upstream?: import('./metrics-api.js').Refusal }} [more]
   */
  const insteadOfLive = async (part, code, more = {}) => {
    const taken = await takenFor(part);
    if (taken !== null) return json({ ...taken, notLive: reason(code, more) });
    return json({ error: reason(code, more) }, STATUS[code], more.retryAfter ? { 'Retry-After': String(more.retryAfter) } : {});
  };

  return guarded(async (request) => {
    const asked = addressOf(request).searchParams;
    const part = asked.get('part') === 'live' ? 'live' : 'all';
    const zone = validZone(asked.get('tz'));
    const token = env.VERCEL_STATS_TOKEN?.trim();

    if (!token) {
      const taken = await takenFor(part);
      return taken === null ? json({ error: reason('no_snapshot') }, 503) : json(taken);
    }

    const at = now();
    if (at < held.until) return insteadOfLive(part, held.code, { retryAfter: secondsLeft(), upstream: held.upstream });

    const parts = kept.get(zone) ?? new Map();
    kept.delete(zone);
    kept.set(zone, parts);
    if (kept.size > ZONES_KEPT) kept.delete(/** @type {string} */ (kept.keys().next().value));
    let entry = parts.get(part);
    if (!entry || at >= entry.until) {
      const answer = collect({ part, zone, now: at, ask: asking(token) }).then((stats) => ({ mode: 'live', ...stats }));
      entry = { until: at + keepFor, answer };
      parts.set(part, entry);
    }
    try {
      return json(await entry.answer);
    } catch (error) {
      // A failure is not kept: the next to ask tries again.
      if (parts.get(part) === entry) parts.delete(part);
      // A fault of this code over what Vercel sent counts as an answer that could not be read. Nothing of it is logged.
      const failed = error instanceof MetricsError ? error : new MetricsError('bad_answer');
      console.error(`admin stats: ${failed.code}${failed.status ? ` ${failed.status}` : ''}`);
      const retryAfter = now() < held.until ? secondsLeft() : failed.retryAfter;
      return insteadOfLive(part, failed.code, { retryAfter, upstream: failed.upstream });
    }
  }, allowHost);
}
