/**
 * One question to Vercel's metrics API with the token. The token goes out in one header of that request and
 * nowhere else: no error made here holds it, or anything that Vercel said back but what `refusalOf` picks out.
 */
import { METRICS_URL } from './config.js';

/** How long one question may take. */
const PATIENCE = 8_000;
/** The longest the page is told to wait before it asks again. */
const LONGEST_WAIT = 3_600;

/** @typedef {{ status: number, code: string | null, invalidToken: boolean }} Refusal */

export class MetricsError extends Error {
  /**
   * @param {'token_refused' | 'rate_limited' | 'used_up' | 'timeout' | 'unreachable' | 'refused' | 'bad_answer'} code
   * @param {{ status?: number, retryAfter?: number, upstream?: Refusal }} [of]
   */
  constructor(code, { status, retryAfter, upstream } = {}) {
    super(code);
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
    this.upstream = upstream;
  }
}

/**
 * What may be told of a refused token, and all that is taken from Vercel's answer: the status, its code for the
 * error when that is a plain word, and whether it knows the token at all. The rest could say anything back,
 * the token too.
 * @param {Response} response
 * @param {string} token
 * @returns {Promise<Refusal>}
 */
async function refusalOf(response, token) {
  const said = await response.json().then((body) => body?.error, () => undefined);
  const code = typeof said?.code === 'string' && /^[a-z_]{1,40}$/.test(said.code) && !said.code.includes(token) ? said.code : null;
  return { status: response.status, code, invalidToken: said?.invalidToken === true };
}

/** Seconds to wait, from whichever of the two headers says it, and a minute where neither does. */
/** @param {Headers} headers @param {number} now */
function waitOf(headers, now) {
  const after = Number(headers.get('retry-after') || NaN);
  const reset = Number(headers.get('x-ratelimit-reset') || NaN) - Math.floor(now / 1000);
  const seconds = after > 0 ? after : reset > 0 ? reset : 60;
  return Math.min(Math.ceil(seconds), LONGEST_WAIT);
}

/**
 * @param {{ token: string, fetch?: typeof globalThis.fetch, patience?: number, now?: () => number }} of
 * @returns {(body: object) => Promise<unknown>}
 */
export function metricsApi({ token, fetch = globalThis.fetch, patience = PATIENCE, now = Date.now }) {
  return async (body) => {
    let response;
    try {
      response = await fetch(METRICS_URL, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        // The API has no reason to send the question elsewhere, and the token must not travel on.
        redirect: 'error',
        signal: AbortSignal.timeout(patience),
      });
    } catch (error) {
      throw new MetricsError(error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'unreachable');
    }
    const { status } = response;
    if (status === 401 || status === 403) throw new MetricsError('token_refused', { status, upstream: await refusalOf(response, token) });
    if (status === 429) {
      // Only one word of the answer is read, to tell the daily allowance from the limit of the moment.
      const reason = await response.json().then((said) => said?.error?.reason, () => undefined);
      throw new MetricsError(reason === 'query_bytes_limit' ? 'used_up' : 'rate_limited', { status, retryAfter: waitOf(response.headers, now()) });
    }
    if (!response.ok) throw new MetricsError('refused', { status });
    try {
      return await response.json();
    } catch {
      throw new MetricsError('bad_answer', { status });
    }
  };
}
