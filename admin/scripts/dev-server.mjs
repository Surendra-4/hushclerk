/**
 * The admin page on this machine, with made-up figures, for the browser tests and for looking at it.
 *
 *   node admin/scripts/dev-server.mjs --allow-local-host [--port 47400] [--scenario busy]
 *
 * The figures are those of a site around the present moment. --clock-offset <milliseconds> moves the stand-in's
 * clock from the machine's: the browser tests pass it, and nobody else needs to.
 *
 * It listens on 127.0.0.1 only. The page and the two functions are the real ones; Vercel's metrics API and the
 * public site behind them are stand-ins, so nothing here asks anybody for anything. A request may pick another
 * scenario with the header x-scenario, and with x-run it gets functions of its own, which remember nothing that
 * another run asked of them. Without --allow-local-host the guard is as it is on Vercel, and every
 * /api answer is 404: the flag belongs to this script, which is not uploaded, and no setting of the project can
 * stand in for it.
 */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collect } from '../lib/collect.js';
import { CHECKS, healthHandler } from '../lib/health.js';
import { statsHandler } from '../lib/stats.js';
import { busy, fakeMetrics, hostile, quiet, answer as counted } from '../tests/fixtures/fake-metrics.js';

export const SCENARIOS = [
  'quiet', 'busy', 'empty', 'hostile', 'snapshot', 'no-snapshot',
  // Live figures that do not come, with a snapshot to show instead: see handlers().
  'failing', 'unknown-token', 'one-project', 'rate-limited', 'whole-fails',
  // The same as one-project, with no snapshot.
  'one-project-bare',
  'site-down', 'signed-out',
];

const PUBLIC = fileURLToPath(new URL('../public/', import.meta.url));
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml' };

/** The headers Vercel adds to every answer of the project, so that the page runs under its policy here too. */
const settings = /** @type {{ headers: { source: string, headers: { key: string, value: string }[] }[] }} */ (
  JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'))
);
const HEADERS = Object.fromEntries(
  // Lower case, so that where a function sets the same header its own one stands, and it is not sent twice.
  settings.headers.filter(({ source }) => source === '/(.*)').flatMap(({ headers }) => headers.map(({ key, value }) => [key.toLowerCase(), value])),
);

const local = (/** @type {string} */ host) => /^127\.0\.0\.1(:\d+)?$/.test(host);

/** A public site that answers everything as it should, or, "down", gets the home page wrong and one tool not at all. */
const publicSite = (/** @type {boolean} */ down) => async (/** @type {any} */ url, /** @type {any} */ init) => {
  const { pathname } = new URL(url);
  await new Promise((resolve) => setTimeout(resolve, 3 + (pathname.length % 7) * 4));
  if (down && pathname === '/batch-replace/') {
    await new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason)));
  }
  const expected = CHECKS.find(({ path }) => path === pathname)?.expected ?? 404;
  return new Response('', { status: down && pathname === '/' ? 500 : expected });
};

/** The stats and health functions as each scenario has them, by the clock `now`. */
function handlers(
  /** @type {string} */ scenario,
  /** @type {((host: string) => boolean) | undefined} */ allowHost,
  /** @type {() => number} */ now,
) {
  const month = scenario === 'busy' ? busy(now()) : [];
  const views = { busy: () => month, empty: () => [], hostile: () => hostile(now()) }[scenario] ?? (() => quiet(now()));
  const refusal = (/** @type {number} */ status, headers = {}, error = {}) => async () => new Response(JSON.stringify({ error }), { status, headers });
  // What Vercel sends for a token it does not know, and for one that was made for a single project.
  const unknown = refusal(403, {}, { code: 'forbidden', message: 'Not authorized', invalidToken: true });
  const elsewhere = refusal(403, {}, { code: 'forbidden', message: 'You do not have permission to access this resource.' });
  const counting = fakeMetrics(views);
  /** The two parts of every half minute answer, and the question for the days does not. */
  const wholeFails = async (/** @type {any} */ url, /** @type {any} */ init) =>
    JSON.parse(init.body).calendarBucket ? refusal(500)() : counting(url, init);
  const fetch =
    {
      failing: refusal(500),
      'unknown-token': unknown,
      'one-project': elsewhere,
      'one-project-bare': elsewhere,
      'rate-limited': refusal(429, { 'Retry-After': '600' }),
      'whole-fails': wholeFails,
    }[scenario] ?? counting;
  const live = !['snapshot', 'no-snapshot'].includes(scenario);
  const taken = async () => {
    const then = now() - 2 * 3_600_000;
    const ask = async (/** @type {object} */ body) => counted(quiet(then), body).body;
    return { mode: /** @type {const} */ ('snapshot'), ...(await collect({ part: 'all', zone: 'Asia/Kolkata', now: then, ask })) };
  };
  return {
    stats: statsHandler({
      env: live ? { VERCEL_STATS_TOKEN: 'not a real one' } : {},
      fetch,
      snapshot: /** @type {any} */ (['no-snapshot', 'one-project-bare'].includes(scenario) ? async () => null : taken),
      keepFor: 0,
      now,
      allowHost,
    }),
    health: healthHandler({ fetch: /** @type {any} */ (publicSite(scenario === 'site-down')), now, keepFor: 0, patience: 500, allowHost }),
  };
}

/** @param {{ port: number, scenario?: string, allowLocalHost?: boolean, clockOffset?: number }} of */
export function start({ port, scenario = 'quiet', allowLocalHost = false, clockOffset = 0 }) {
  const allowHost = allowLocalHost ? local : undefined;
  // The machine's clock, unless the browser tests have moved the stand-in to a moment of their own choosing.
  const now = () => Date.now() + clockOffset;
  /** @type {Map<string, ReturnType<typeof handlers>>} */
  const made = new Map();

  /** @param {import('node:http').IncomingMessage} incoming @param {import('node:http').ServerResponse} outgoing */
  const serve = async (incoming, outgoing) => {
    // The request line is read as a path of this machine, whatever it looks like; the guard goes by the Host header.
    const url = new URL(`http://127.0.0.1${incoming.url ?? '/'}`);
    const send = (/** @type {number} */ status, /** @type {Record<string, string>} */ headers, /** @type {string | Buffer} */ body) => {
      outgoing.writeHead(status, { ...HEADERS, ...headers });
      outgoing.end(body);
    };
    if (url.pathname.startsWith('/api/')) {
      const asked = String(incoming.headers['x-scenario'] ?? scenario);
      const name = SCENARIOS.includes(asked) ? asked : scenario;
      // As Vercel answers somebody who is not signed in, in front of the functions.
      if (name === 'signed-out') return send(302, { Location: 'https://vercel.com/sso-api?url=somewhere' }, '');
      const key = `${name} ${incoming.headers['x-run'] ?? ''}`;
      let set = made.get(key);
      if (!set) made.set(key, (set = handlers(name, allowHost, now)));
      const handler = url.pathname === '/api/stats' ? set.stats : url.pathname === '/api/health' ? set.health : undefined;
      if (!handler) return send(404, {}, '');
      const headers = /** @type {Record<string, string>} */ (incoming.headers);
      const response = await handler(new Request(url, { method: incoming.method, headers }));
      return send(response.status, Object.fromEntries(response.headers), Buffer.from(await response.arrayBuffer()));
    }
    const file = join(PUBLIC, normalize(url.pathname === '/' ? '/index.html' : url.pathname));
    const type = TYPES[/** @type {keyof typeof TYPES} */ (extname(file))];
    if (!file.startsWith(PUBLIC) || !type) return send(404, {}, '');
    try {
      return send(200, { 'Content-Type': `${type}; charset=utf-8` }, await readFile(file));
    } catch {
      return send(404, {}, '');
    }
  };
  const server = createServer((incoming, outgoing) => {
    // A request that cannot be made into one, such as a TRACE, is refused and does not bring the server down.
    serve(incoming, outgoing).catch(() => {
      if (!outgoing.headersSent) outgoing.writeHead(400, HEADERS);
      outgoing.end();
    });
  });
  server.listen(port, '127.0.0.1');
  return server;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const option = (/** @type {string} */ name) => {
    const at = process.argv.indexOf(name);
    return at > 0 ? process.argv[at + 1] : undefined;
  };
  const port = Number(option('--port') ?? 47400);
  start({ port, scenario: option('--scenario'), allowLocalHost: process.argv.includes('--allow-local-host'), clockOffset: Number(option('--clock-offset') ?? 0) });
  console.log(`http://127.0.0.1:${port}/`);
}
