import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AT_ONCE } from '../lib/collect.js';
import { METRICS_URL, PROJECT_ID, TEAM_ID } from '../lib/config.js';
import { MESSAGES, readSnapshot, statsHandler } from '../lib/stats.js';
import { answer, fakeMetrics, quiet } from './fixtures/fake-metrics.js';

/** 04:00 on 29 December 2026 in India, 22:30 on the 28th by UTC. */
const NOW = Date.parse('2026-12-28T22:30:00.000Z');
const ADMIN = 'https://hushclerk-admin-surendras-projects-33d37bc6.vercel.app';
// With spaces in it, so that no scanner of the repository takes it for a real one.
const TOKEN = 'made up: it must never be shown';

const get = (handler: (request: Request) => Promise<Response>, query = '') => handler(new Request(`${ADMIN}/api/stats${query}`));

/** A live handler on the quiet site, with what it asked. */
function live(more: Parameters<typeof statsHandler>[0] = {}) {
  const asked: { url: string; init: any }[] = [];
  const handler = statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch: fakeMetrics(() => quiet(NOW), asked), now: () => NOW, ...more });
  return { handler, asked, bodies: () => asked.map(({ init }) => JSON.parse(init.body)) };
}

/** A whole answer as the snapshot script would have taken it, on the quiet site. */
async function taken() {
  const { handler } = live();
  return { ...(await (await get(handler)).json()), mode: 'snapshot' as const };
}

afterEach(() => vi.restoreAllMocks());

describe('with the token', () => {
  it('asks Vercel, and says that the figures are live', async () => {
    const { handler, asked } = live();
    const response = await get(handler);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    const stats = await response.json();
    expect(stats).toMatchObject({ mode: 'live', part: 'all', generatedAt: '2026-12-28T22:30:00.000Z', timeZone: 'Asia/Kolkata' });
    expect(stats.totals.live).toMatchObject({ visitors: 1, views: 2 });
    expect(stats.totals.today).toMatchObject({ visitors: 3, views: 4, before: { visitors: 0, views: 0 } });
    expect(stats.totals.week).toMatchObject({ visitors: 9, views: 14, before: { visitors: 0, views: 0 } });
    expect(stats.totals.month).toMatchObject({ visitors: 9, views: 14, before: null });
    expect([stats.series.days.length, stats.series.hours.length, stats.series.minutes.length]).toEqual([30, 24, 60]);
    expect(stats.countries.rows).toEqual([
      { value: 'IN', visitors: 4, views: 5 },
      { value: 'GB', visitors: 2, views: 5 },
      { value: 'AE', visitors: 1, views: 2 },
      { value: 'DE', visitors: 1, views: 1 },
      { value: 'US', visitors: 1, views: 1 },
    ]);
    expect(asked.map(({ url }) => url)).toEqual(Array(14).fill(METRICS_URL));
  });

  it('asks for the page views of the public site and of nothing else', async () => {
    const { handler, asked, bodies } = live();
    await get(handler);
    for (const { init } of asked) {
      expect(init.method).toBe('POST');
      expect(init.headers.Authorization).toBe(`Bearer ${TOKEN}`);
      expect(init.redirect).toBe('error');
    }
    for (const body of bodies()) {
      expect(body.scope).toEqual({ ownerId: TEAM_ID, projectIds: [PROJECT_ID] });
      expect(Object.values(body.metrics).map((metric: any) => metric.metric)).toEqual(Array(Object.keys(body.metrics).length).fill('vercel.analytics.page_view.count'));
      // The API refuses a time range with a fraction of a second.
      expect(body.timeRange.start).toMatch(/:\d\d\.000Z$/);
      expect(body.timeRange.end).toMatch(/:\d\d\.000Z$/);
      expect(JSON.stringify(body)).not.toContain(TOKEN);
    }
  });

  it('asks for no more than it needs every half minute', async () => {
    const { handler, asked } = live();
    const stats = await (await get(handler, '?part=live')).json();
    expect(asked).toHaveLength(2);
    expect(Object.keys(stats).toSorted()).toEqual(['generatedAt', 'mode', 'part', 'series', 'timeZone', 'totals']);
    expect(Object.keys(stats.totals)).toEqual(['live']);
    expect(Object.keys(stats.series)).toEqual(['minutes']);
  });

  it(`has no more than ${AT_ONCE} questions out at a time`, async () => {
    let out = 0;
    let most = 0;
    const counting = fakeMetrics(() => quiet(NOW));
    const fetch: typeof globalThis.fetch = async (url, init) => {
      most = Math.max(most, ++out);
      await new Promise((resolve) => setTimeout(resolve, 5));
      out--;
      return counting(url, init);
    };
    await get(statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch, now: () => NOW }));
    expect(most).toBe(AT_ONCE);
  });

  it('gives the same answer again for 25 seconds, for the same part and zone', async () => {
    let now = NOW;
    const { handler, asked } = live({ now: () => now });
    await get(handler, '?part=live');
    now += 24_000;
    expect((await (await get(handler, '?part=live')).json()).generatedAt).toBe('2026-12-28T22:30:00.000Z');
    expect(asked).toHaveLength(2);
    await get(handler, '?part=live&tz=Europe/Paris');
    expect(asked).toHaveLength(4);
    now += 2_000;
    expect((await (await get(handler, '?part=live')).json()).generatedAt).toBe('2026-12-28T22:30:26.000Z');
    expect(asked).toHaveLength(6);
  });
});

describe('the time zone of the question', () => {
  it.each([
    ['', 'Asia/Kolkata', '2026-12-28T18:30:00.000Z'],
    ['?tz=America/New_York', 'America/New_York', '2026-12-28T05:00:00.000Z'],
    ['?tz=UTC', 'UTC', '2026-12-28T00:00:00.000Z'],
    ['?tz=Not/AZone', 'Asia/Kolkata', '2026-12-28T18:30:00.000Z'],
    ['?tz=%2B05:30', 'Asia/Kolkata', '2026-12-28T18:30:00.000Z'],
    ['?tz=%3Cscript%3E', 'Asia/Kolkata', '2026-12-28T18:30:00.000Z'],
    ['?tz=', 'Asia/Kolkata', '2026-12-28T18:30:00.000Z'],
  ])('"%s" counts the days of %s', async (query, zone, today) => {
    const { handler, bodies } = live();
    const stats = await (await get(handler, query)).json();
    expect(stats.timeZone).toBe(zone);
    expect(stats.totals.today.from).toBe(today);
    expect(stats.series.days.at(-1).at).toBe(today);
    expect(bodies().filter((body) => body.calendarBucket)).toEqual([expect.objectContaining({ calendarBucket: { unit: 'day', count: 1, timezone: zone } })]);
  });
});

describe('without the token', () => {
  it('hands out the figures that were taken before the deployment, and asks nobody anything', async () => {
    const snapshot = await taken();
    const fetch = vi.fn();
    for (const env of [{}, { VERCEL_STATS_TOKEN: '' }, { VERCEL_STATS_TOKEN: '  ' }]) {
      const handler = statsHandler({ env, fetch, now: () => NOW + 7_200_000, snapshot: async () => snapshot });
      const response = await get(handler, '?tz=Europe/Paris');
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual(snapshot);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('hands out the two parts of them that the page asks for every half minute', async () => {
    const snapshot = await taken();
    const handler = statsHandler({ env: {}, fetch: vi.fn(), snapshot: async () => snapshot });
    expect(await (await get(handler, '?part=live')).json()).toEqual({
      mode: 'snapshot',
      generatedAt: snapshot.generatedAt,
      timeZone: 'Asia/Kolkata',
      part: 'live',
      totals: { live: snapshot.totals.live },
      series: { minutes: snapshot.series.minutes },
    });
  });

  it('answers live by itself once the variable is there', async () => {
    const env: Record<string, string> = {};
    const handler = statsHandler({ env, fetch: fakeMetrics(() => quiet(NOW)), now: () => NOW, snapshot: taken });
    expect((await (await get(handler)).json()).mode).toBe('snapshot');
    env.VERCEL_STATS_TOKEN = TOKEN;
    expect((await (await get(handler)).json()).mode).toBe('live');
  });

  it('says that there are no figures when none were taken', async () => {
    const handler = statsHandler({ env: {}, fetch: vi.fn(), snapshot: async () => null });
    const response = await get(handler);
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: { code: 'no_snapshot', message: MESSAGES.no_snapshot } });
  });

  it('takes a snapshot file only when it is a whole one', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'admin-snapshot-'));
    const file = (name: string, text: string) => {
      writeFileSync(join(folder, name), text);
      return join(folder, name);
    };
    const whole = await taken();
    expect(await readSnapshot(file('whole.json', JSON.stringify(whole)))).toEqual(whole);
    expect(await readSnapshot(join(folder, 'missing.json'))).toBeNull();
    expect(await readSnapshot(file('broken.json', '{"mode":"snapshot",'))).toBeNull();
    expect(await readSnapshot(file('null.json', 'null'))).toBeNull();
    for (const [name, spoiled] of Object.entries({
      live: { ...whole, mode: 'live' },
      part: { ...whole, part: 'live' },
      undated: { ...whole, generatedAt: 'yesterday' },
      totals: { ...whole, totals: { live: whole.totals.live } },
      series: { ...whole, series: {} },
      list: { ...whole, countries: undefined },
    })) {
      expect(await readSnapshot(file(`${name}.json`, JSON.stringify(spoiled))), name).toBeNull();
    }
  });
});

describe('when Vercel does not answer', () => {
  const upstream = (status: number, body = '{"error":{}}', headers: Record<string, string> = {}) => async () => new Response(body, { status, headers });

  it.each<[what: string, fetch: typeof globalThis.fetch, status: number, code: keyof typeof MESSAGES]>([
    ['the token is refused', upstream(403), 502, 'token_refused'],
    ['the token is not known', upstream(401), 502, 'token_refused'],
    ['it refuses the question', upstream(400), 502, 'refused'],
    ['it fails', upstream(500), 502, 'refused'],
    ['it answers with something else', upstream(200, '<html>'), 502, 'bad_answer'],
    ['it cannot be reached', async () => Promise.reject(new TypeError('fetch failed')), 502, 'unreachable'],
    [
      'it takes too long',
      (_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))),
      504,
      'timeout',
    ],
  ])('says so when %s', async (_what, fetch, status, code) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await get(statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch, now: () => NOW, patience: 20 }));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code, message: MESSAGES[code] } });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('tries again when asked again, and keeps no failure', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let down = true;
    const counting = fakeMetrics(() => quiet(NOW));
    const handler = statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch: async (url, init) => (down ? upstream(500)() : counting(url, init)), now: () => NOW });
    expect((await get(handler)).status).toBe(502);
    down = false;
    expect((await get(handler)).status).toBe(200);
  });

  it.each([
    ['{"error":{"reason":"request_rate_limit"}}', { 'Retry-After': '90' }, 'rate_limited', 90],
    ['{"error":{"reason":"query_bytes_limit"}}', { 'X-RateLimit-Reset': String(NOW / 1000 + 600) }, 'used_up', 600],
    ['not JSON', {}, 'rate_limited', 60],
    ['{}', { 'Retry-After': '999999' }, 'rate_limited', 3600],
  ] as const)('leaves Vercel alone for as long as it asks: %s %o', async (body, headers, code, seconds) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let now = NOW;
    const fetch = vi.fn(upstream(429, body, headers));
    const handler = statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch, now: () => now });
    const refused = await get(handler);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe(String(seconds));
    expect(await refused.json()).toEqual({ error: { code, message: MESSAGES[code], retryAfterSeconds: seconds } });

    const asked = fetch.mock.calls.length;
    now += (seconds - 1) * 1000;
    expect((await get(handler, '?part=live')).status).toBe(429);
    expect(fetch.mock.calls).toHaveLength(asked);
    now += 1000;
    await get(handler);
    expect(fetch.mock.calls.length).toBeGreaterThan(asked);
  });

  it('never shows the token, in an answer or in the log, whatever Vercel or the runtime says back', async () => {
    const logged: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
    }
    const echo = `Bearer ${TOKEN}`;
    const ways: Record<string, typeof globalThis.fetch> = {
      'refused, and it says the token back': upstream(403, JSON.stringify({ error: { message: echo } }), { 'x-echo': echo }),
      'rate limited, and it says the token back': upstream(429, JSON.stringify({ error: { message: echo, reason: echo } }), { 'Retry-After': '1' }),
      'failed, and it says the token back': upstream(500, echo),
      'an error that names the header': async () => Promise.reject(new TypeError(`Invalid header: ${echo}`)),
      'a fault nobody foresaw': async () =>
        ({ status: 200, ok: true, headers: new Headers(), json: async () => ({ summary: { [echo]: 1 }, series: echo }) }) as unknown as Response,
    };
    for (const [what, fetch] of Object.entries(ways)) {
      const response = await get(statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch, now: () => NOW }));
      expect(response.ok, what).toBe(false);
      expect(`${await response.text()} ${JSON.stringify([...response.headers])}`, what).not.toContain(TOKEN);
    }
    expect(JSON.stringify(logged)).not.toContain(TOKEN);
    expect(logged.length).toBeGreaterThan(0);
  });

  it('counts an answer that asks for nothing as nothing, and not as a fault', async () => {
    const empty = async (_url: unknown, init: any) => Response.json(answer([], JSON.parse(init.body)).body);
    const stats = await (await get(statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch: empty as typeof globalThis.fetch, now: () => NOW }))).json();
    expect(stats.totals.month).toMatchObject({ visitors: 0, views: 0 });
    expect(stats.series.days).toHaveLength(30);
    expect(stats.pages).toEqual({ rows: [], more: false });
  });
});
