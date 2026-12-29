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

const get = (handler: (request: Request) => Promise<Response>, query = '') =>
  handler(new Request(`${ADMIN}/api/stats${query}`, { headers: { host: new URL(ADMIN).host } }));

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
  /** A handler with the token and an API that fails, with no figures to fall back on unless they are given. */
  const failing = (fetch: typeof globalThis.fetch, more: Parameters<typeof statsHandler>[0] = {}) =>
    statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch, now: () => NOW, snapshot: async () => null, ...more });
  const quietly = () => vi.spyOn(console, 'error').mockImplementation(() => {});
  /** The half minute's two parts of a snapshot, as the function cuts them out. */
  const half = ({ mode, generatedAt, timeZone, totals, series }: Awaited<ReturnType<typeof taken>>) => ({
    mode,
    generatedAt,
    timeZone,
    part: 'live',
    totals: { live: totals.live },
    series: { minutes: series.minutes },
  });
  const refusedAs = (status: number) => ({ retryAfterSeconds: 600, upstream: { status, code: null, invalidToken: false } });

  const WAYS: [what: string, fetch: typeof globalThis.fetch, status: number, code: keyof typeof MESSAGES, more: object][] = [
    ['the token is refused', upstream(403), 502, 'token_refused', refusedAs(403)],
    ['the token is not signed in', upstream(401), 502, 'token_refused', refusedAs(401)],
    ['it refuses the question', upstream(400), 502, 'refused', {}],
    ['it fails', upstream(500), 502, 'refused', {}],
    ['it answers with something else', upstream(200, '<html>'), 502, 'bad_answer', {}],
    ['it answers with JSON of another shape', upstream(200, '{"series":"none"}'), 502, 'bad_answer', {}],
    ['it cannot be reached', async () => Promise.reject(new TypeError('fetch failed')), 502, 'unreachable', {}],
    ['it takes too long', (_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason))), 504, 'timeout', {}],
    ['it asks to be left alone', upstream(429, '{}', { 'Retry-After': '30' }), 429, 'rate_limited', { retryAfterSeconds: 30 }],
    ['the day’s allowance is used up', upstream(429, '{"error":{"reason":"query_bytes_limit"}}', { 'Retry-After': '900' }), 429, 'used_up', { retryAfterSeconds: 900 }],
  ];

  it.each(WAYS)('hands out the snapshot and says why, when %s', async (_what, fetch, _status, code, more) => {
    quietly();
    const snapshot = await taken();
    const handler = failing(fetch, { snapshot: async () => snapshot, patience: 20 });
    for (const [query, figures] of [
      ['', snapshot],
      ['?part=live', half(snapshot)],
    ] as const) {
      const response = await get(handler, query);
      expect(response.status).toBe(200);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toEqual({ ...figures, notLive: { code, message: MESSAGES[code], ...more } });
    }
  });

  it.each(WAYS)('says so when %s and there is no snapshot either', async (_what, fetch, status, code, more) => {
    quietly();
    const response = await get(failing(fetch, { patience: 20 }));
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ error: { code, message: MESSAGES[code], ...more } });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('answers live by itself as soon as Vercel does, and keeps no failure', async () => {
    quietly();
    let down = true;
    const snapshot = await taken();
    const counting = fakeMetrics(() => quiet(NOW));
    const handler = failing(async (url, init) => (down ? upstream(500)() : counting(url, init)), { snapshot: async () => snapshot });
    expect(await (await get(handler)).json()).toMatchObject({ mode: 'snapshot', notLive: { code: 'refused' } });
    down = false;
    const after = await (await get(handler)).json();
    expect(after.mode).toBe('live');
    expect(after).not.toHaveProperty('notLive');
  });

  it.each([
    ['{"error":{"reason":"request_rate_limit"}}', { 'Retry-After': '90' }, 'rate_limited', 90],
    ['{"error":{"reason":"query_bytes_limit"}}', { 'X-RateLimit-Reset': String(NOW / 1000 + 600) }, 'used_up', 600],
    ['not JSON', {}, 'rate_limited', 60],
    ['{}', { 'Retry-After': '999999' }, 'rate_limited', 3600],
  ] as const)('leaves Vercel alone for as long as it asks: %s %o', async (body, headers, code, seconds) => {
    quietly();
    let now = NOW;
    const snapshot = await taken();
    const fetch = vi.fn(upstream(429, body, headers));
    const bare = failing(fetch, { now: () => now });
    const refused = await get(bare);
    expect(refused.status).toBe(429);
    expect(refused.headers.get('retry-after')).toBe(String(seconds));
    expect(await refused.json()).toEqual({ error: { code, message: MESSAGES[code], retryAfterSeconds: seconds } });

    const asked = fetch.mock.calls.length;
    now += (seconds - 1) * 1000;
    expect((await get(bare, '?part=live')).status).toBe(429);
    expect(fetch.mock.calls).toHaveLength(asked);
    now += 1000;
    await get(bare);
    expect(fetch.mock.calls.length).toBeGreaterThan(asked);

    // With figures to show: the same wait, and the reason beside them. From the start again, since a reset that is
    // named as a moment has passed by now.
    now = NOW;
    const full = vi.fn(upstream(429, body, headers));
    const handler = failing(full, { now: () => now, snapshot: async () => snapshot });
    await get(handler);
    const before = full.mock.calls.length;
    now += 1000;
    expect((await (await get(handler, '?part=live')).json()).notLive).toEqual({ code, message: MESSAGES[code], retryAfterSeconds: seconds - 1 });
    expect(full.mock.calls).toHaveLength(before);
  });

  it.each([
    [403, '{"error":{"code":"forbidden","message":"Not authorized","invalidToken":true}}', 'forbidden', true],
    [403, '{"error":{"code":"forbidden","message":"You do not have permission"}}', 'forbidden', false],
    [401, '{"error":{"code":"not_authorized","invalidToken":false}}', 'not_authorized', false],
    [403, '{"error":{"code":"Forbidden: no","invalidToken":"true"}}', null, false],
    [403, `{"error":{"code":"${'a'.repeat(41)}","invalidToken":1}}`, null, false],
    [403, '{"error":{"code":403}}', null, false],
    [401, '{"error":{"code":"invalid_token"}}', 'invalid_token', false],
    [401, '{"error":{"code":"missing_token"}}', 'missing_token', false],
    [401, '{"error":{"code":"unauthorized"}}', 'unauthorized', false],
    // A plain word that is none of the known ones, and one that is a piece of the token: neither is passed on.
    [403, '{"error":{"code":"some_new_word"}}', null, false],
    [403, '{"error":{"code":"made"}}', null, false],
    [403, 'not JSON', null, false],
    [403, 'null', null, false],
  ])('tells of a refused token the status, a known code and whether Vercel knows it: %i %s', async (status, body, code, invalidToken) => {
    quietly();
    const response = await get(failing(upstream(status, body)));
    expect((await response.json()).error.upstream).toEqual({ status, code, invalidToken });
  });

  it('never passes on a token-like string that Vercel says back, in an answer or in the log', async () => {
    const logged: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
    }
    // Put together here, so that no scanner of the repository finds something that looks like a key.
    const echoed = ['Zk3', 'aQ9', 'pL2', 'mN8', 'xR5', 'tY7', 'wB4', 'cD6'].join('');
    const body = JSON.stringify({ error: { code: echoed, message: `Bearer ${echoed}`, reason: echoed, invalidToken: echoed, [echoed]: echoed }, [echoed]: echoed });
    const snapshot = await taken();
    for (const status of [200, 400, 401, 403, 429, 500]) {
      for (const figures of [null, snapshot]) {
        for (const query of ['', '?part=live']) {
          const response = await get(failing(upstream(status, body, { 'x-echo': echoed, 'retry-after': '1' }), { snapshot: async () => figures }), query);
          expect(`${await response.text()} ${JSON.stringify([...response.headers])}`, `${status}`).not.toContain(echoed);
        }
      }
    }
    expect(JSON.stringify(logged)).not.toContain(echoed);
    expect(logged.length).toBeGreaterThan(0);
  });

  it('drops even a plain code when it is the token', async () => {
    quietly();
    const plain = ['abcd', 'efgh', 'ijkl', 'mnop', 'qrst', 'uvwx'].join('');
    const fetch = upstream(403, JSON.stringify({ error: { code: plain } }));
    const response = await get(statsHandler({ env: { VERCEL_STATS_TOKEN: plain }, fetch, now: () => NOW, snapshot: async () => null }));
    const text = await response.text();
    expect(text).not.toContain(plain);
    expect(JSON.parse(text).error.upstream.code).toBeNull();
  });

  it('never shows the token, in an answer or in the log, whatever Vercel or the runtime says back', async () => {
    const logged: unknown[] = [];
    for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args));
    }
    const echo = `Bearer ${TOKEN}`;
    const snapshot = await taken();
    const ways: Record<string, typeof globalThis.fetch> = {
      'refused, and it says the token back': upstream(403, JSON.stringify({ error: { message: echo, code: TOKEN } }), { 'x-echo': echo }),
      'rate limited, and it says the token back': upstream(429, JSON.stringify({ error: { message: echo, reason: echo } }), { 'Retry-After': '1' }),
      'failed, and it says the token back': upstream(500, echo),
      'an error that names the header': async () => Promise.reject(new TypeError(`Invalid header: ${echo}`)),
      'a fault nobody foresaw': async () =>
        ({ status: 200, ok: true, headers: new Headers(), json: async () => ({ summary: { [echo]: 1 }, series: echo }) }) as unknown as Response,
    };
    for (const [what, fetch] of Object.entries(ways)) {
      for (const figures of [null, snapshot]) {
        const response = await get(failing(fetch, { snapshot: async () => figures }));
        expect(response.ok, what).toBe(figures !== null);
        expect(`${await response.text()} ${JSON.stringify([...response.headers])}`, what).not.toContain(TOKEN);
      }
    }
    expect(JSON.stringify(logged)).not.toContain(TOKEN);
    expect(logged.length).toBeGreaterThan(0);
  });

  it('counts an answer that asks for nothing as nothing, and not as a fault', async () => {
    const empty = async (_url: unknown, init: any) => Response.json(answer([], JSON.parse(init.body)).body);
    const stats = await (await get(failing(empty as typeof globalThis.fetch))).json();
    expect(stats.totals.month).toMatchObject({ visitors: 0, views: 0 });
    expect(stats.series.days).toHaveLength(30);
    expect(stats.pages).toEqual({ rows: [], more: false });
  });
});
