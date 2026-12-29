/**
 * GET /api/health: asks the public site for a fixed list of its addresses and says what came back and how long
 * it took. The list is written here and in pages.js: nothing of the request has a say in what is fetched.
 */
import { SITE } from './config.js';
import { guarded, json } from './guard.js';
import { TOOL_PAGES } from './pages.js';

export const CHECKS = [
  { path: '/', name: 'Home', expected: 200 },
  ...TOOL_PAGES.map(({ path, name }) => ({ path, name, expected: 200 })),
  { path: '/pricing/', name: 'Pricing', expected: 200 },
  { path: '/privacy/', name: 'Privacy', expected: 200 },
  { path: '/sitemap-index.xml', name: 'Sitemap', expected: 200 },
  // The same one that ops/check-live.ts asks for.
  { path: '/no-such-page-for-the-live-check/', name: 'An address that does not exist', expected: 404 },
];

/** How long one address may take before it counts as not answering. */
const PATIENCE = 8_000;
const KEEP_FOR = 25_000;

/** @typedef {{ path: string, name: string, expected: number, status: number | null, ms: number | null, ok: boolean, problem: 'timeout' | 'unreachable' | null }} Checked */

/**
 * @param {{ path: string, name: string, expected: number }} check
 * @param {typeof globalThis.fetch} fetch
 * @param {number} patience
 * @returns {Promise<Checked>}
 */
async function ask(check, fetch, patience) {
  const started = performance.now();
  try {
    const response = await fetch(new URL(check.path, SITE), { redirect: 'manual', signal: AbortSignal.timeout(patience) });
    const ms = Math.round(performance.now() - started);
    await response.body?.cancel().catch(() => {});
    return { ...check, status: response.status, ms, ok: response.status === check.expected, problem: null };
  } catch (error) {
    const problem = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' : 'unreachable';
    return { ...check, status: null, ms: null, ok: false, problem };
  }
}

/**
 * @param {{ fetch?: typeof globalThis.fetch, now?: () => number, keepFor?: number, patience?: number, allowHost?: (host: string) => boolean }} [of]
 */
export function healthHandler({ fetch = globalThis.fetch, now = Date.now, keepFor = KEEP_FOR, patience = PATIENCE, allowHost } = {}) {
  /** @type {{ until: number, answer: Promise<object> } | undefined} */
  let kept;
  return guarded(async () => {
    const at = now();
    if (!kept || at >= kept.until) {
      const answer = Promise.all(CHECKS.map((check) => ask(check, fetch, patience))).then((results) => ({
        checkedAt: new Date(at).toISOString(),
        site: SITE,
        results,
      }));
      kept = { until: at + keepFor, answer };
    }
    return json(await kept.answer);
  }, allowHost);
}
