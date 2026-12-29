/**
 * Looks over the live site from the outside: every page, the files for robots and assistants, the
 * samples, the headers, the answer to an address that does not exist, and that the admin page is reached
 * from /admin, closed to whoever has not signed in, and still the holder of its short name. It changes nothing.
 *
 *   node ops/check-live.ts
 *
 * Needs Node 22.18 or later and nothing installed. LIVE_URL names another address to check, for one
 * run. GitHub runs it after every deployment and every six hours: see .github/workflows/live.yml.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { report, summarize } from './src/actions.ts';
import { ADMIN, ADMIN_DOMAIN, LIVE } from './src/address.ts';
import { checkSite } from './src/site-check.ts';
import type { Answer, HeaderRule } from './src/site-check.ts';

const AT_ONCE = 6;
/** Seconds to wait before asking again, when there was no answer or the host said that it was busy. */
const AGAIN_AFTER = [3, 15];

const site = new URL('../site/', import.meta.url);
const { headers: rules } = JSON.parse(readFileSync(new URL('vercel.json', site), 'utf8')) as { headers: HeaderRule[] };
const sampleFolder = new URL('public/samples/', site);
const samples = readdirSync(sampleFolder).map((name) => ({ name, size: statSync(new URL(encodeURIComponent(name), sampleFolder)).size }));

async function fetchOnce(path: string): Promise<Answer> {
  const response = await fetch(new URL(path, LIVE), { redirect: 'manual', signal: AbortSignal.timeout(20_000) });
  const bytes = await response.arrayBuffer();
  const headers = Object.fromEntries(response.headers);
  return {
    status: response.status,
    headers,
    setsCookie: response.headers.getSetCookie().length > 0,
    size: bytes.byteLength,
    text: /^text\/|xml|json/.test(headers['content-type'] ?? '') ? new TextDecoder().decode(bytes) : '',
  };
}

async function get(path: string): Promise<Answer> {
  for (const seconds of AGAIN_AFTER) {
    const answer = await fetchOnce(path).catch(() => null);
    if (answer && answer.status < 500 && answer.status !== 429) return answer;
    await wait(seconds * 1000);
  }
  return fetchOnce(path);
}

/** `get`, but never with more than a few requests on their way at a time. */
const turns = Array.from({ length: AT_ONCE }, () => Promise.resolve());
let next = 0;
function getInTurn(path: string): Promise<Answer> {
  const turn = next++ % AT_ONCE;
  const answer = turns[turn].then(() => get(path));
  turns[turn] = answer.then(() => {}, () => {});
  return answer;
}

const started = performance.now();
const { pages, answers, problems } = await checkSite(getInTurn, { origin: LIVE.origin, rules, samples, admin: ADMIN, adminDomain: ADMIN_DOMAIN });
const seconds = ((performance.now() - started) / 1000).toFixed(1);
const verdict = problems.length === 0 ? 'as it should be' : `${problems.length} ${problems.length === 1 ? 'problem' : 'problems'}`;
console.log(`${LIVE.origin}: ${verdict}. ${pages} pages, ${answers} addresses, ${seconds} s.`);
summarize([`**${LIVE.origin}: ${verdict}.** ${pages} pages, ${answers} addresses, ${seconds} s.`, '', ...problems.map((problem) => `- ${problem}`)].join('\n'));
report('Live site', problems);
