/**
 * What holds in live mode: an answer that is none never counts as nothing, a question ends within its time even
 * when the body stalls, and the questions, each of which costs a share of the day's allowance, are few.
 */
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AT_ONCE, isAnswerTo } from '../lib/collect.js';
import { limiter } from '../lib/limit.js';
import { metricsApi } from '../lib/metrics-api.js';
import { statsHandler } from '../lib/stats.js';
import { takeSnapshot } from '../scripts/snapshot.mjs';
import { answer, fakeMetrics, quiet } from './fixtures/fake-metrics.js';

const NOW = Date.parse('2026-12-28T22:30:00.000Z');
const ADMIN = 'hushclerk-admin-surendras-projects-33d37bc6.vercel.app';
const TOKEN = 'made up: it must never be shown';

const get = (handler: (request: Request) => Promise<Response>, query = '') =>
  handler(new Request(`https://${ADMIN}/api/stats${query}`, { headers: { host: ADMIN } }));
const live = (fetch: typeof globalThis.fetch, more: Parameters<typeof statsHandler>[0] = {}) =>
  statsHandler({ env: { VERCEL_STATS_TOKEN: TOKEN }, fetch, now: () => NOW, snapshot: async () => null, ...more });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => vi.restoreAllMocks());

/** What a 200 could hold that is not an answer: taken for one, each would show a site that nobody has been to. */
const NO_ANSWERS: [string, unknown][] = [
  ['an empty object', {}],
  ['null', null],
  ['an empty list', []],
  ['a text', 'text'],
  ['an error', { error: { code: 'forbidden' } }],
  ['the rows under another name', { data: { summary: [{ values: { views: 9, visitors: 9 } }] } }],
  ['the figures under another name', { summary: [{ totals: { views: 9 } }], series: [] }],
];

describe('an answer of the wrong shape', () => {
  it.each(NO_ANSWERS)('counts as no answer, not as nothing: %s', async (_what, body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await get(live(async () => Response.json(body)));
    expect(response.status).toBe(502);
    expect((await response.json()).error.code).toBe('bad_answer');
  });

  it.each(NO_ANSWERS)('writes no snapshot: %s', async (_what, body) => {
    await expect(takeSnapshot({ ask: async () => body, zone: 'Asia/Kolkata', now: NOW })).rejects.toMatchObject({ code: 'bad_answer' });
  });

  it('is told from an answer by the question: a list of rows, and columns where buckets were asked for', () => {
    const row = { dimensions: {}, values: { views: 1, visitors: null } };
    expect(isAnswerTo({}, { summary: [] })).toBe(true);
    expect(isAnswerTo({}, { summary: [row] })).toBe(true);
    expect(isAnswerTo({ bucketSeconds: 60 }, { summary: [], series: [] })).toBe(true);
    expect(isAnswerTo({ bucketSeconds: 60 }, { summary: [row] })).toBe(false);
    expect(isAnswerTo({ calendarBucket: {} }, { summary: [row], series: [{ values: row.values }] })).toBe(false);
    expect(isAnswerTo({ groupBy: ['country'] }, { summary: [{ values: row.values }] })).toBe(false);
    expect(isAnswerTo({}, { summary: [{ values: { views: '1', visitors: 1 } }] })).toBe(false);
    expect(isAnswerTo({}, { summary: [{ values: { views: 1 } }] })).toBe(false);
    expect(isAnswerTo({}, { summary: [null] })).toBe(false);
  });
});

describe('a stretch that is still running and holds nothing yet', () => {
  const column = (hour: number, views: number | null, visitors: number | null) => ({
    timestamp: `2026-12-28T${hour}:00:00.000Z`,
    dimensions: {},
    values: { views, visitors },
  });

  it('has null for both figures, and is an answer all the same', () => {
    const series = [column(16, 0, null), column(17, 5, 4), column(18, null, null)];
    expect(isAnswerTo({ bucketSeconds: 3600 }, { summary: [{ dimensions: {}, values: { views: 5, visitors: 4 } }], series })).toBe(true);
  });

  // Five past an hour and thirty-five past midnight in India, with the one page view before that midnight: the
  // running day, hour and minute all hold nothing.
  const now = Date.parse('2026-12-28T19:05:30.000Z');
  const views = [{ ...quiet(now)[0], at: now - 45 * 60_000 }];

  it('shows as nothing in each of the three charts, live', async () => {
    const newest: unknown[] = [];
    const metrics = fakeMetrics(() => views);
    const fetch: typeof globalThis.fetch = async (url, init) => {
      const response = await metrics(url, init);
      const { series } = await response.clone().json();
      if (series) newest.push(series.at(-1).values);
      return response;
    };
    const response = await get(live(fetch, { now: () => now }));
    expect(newest).toEqual(Array(3).fill({ views: null, visitors: null }));
    expect(response.status).toBe(200);
    const stats = await response.json();
    expect(stats.mode).toBe('live');
    for (const chart of ['days', 'hours', 'minutes']) expect(stats.series[chart].at(-1), chart).toMatchObject({ visitors: 0, views: 0 });
    expect(stats.totals.today).toMatchObject({ visitors: 0, views: 0 });
    expect(stats.totals.month).toMatchObject({ visitors: 1, views: 1 });
  });

  it('is no hindrance to a snapshot', async () => {
    const snapshot = await takeSnapshot({ ask: async (body) => answer(views, body).body, zone: 'Asia/Kolkata', now });
    expect(snapshot.totals.month).toMatchObject({ visitors: 1, views: 1 });
  });
});

describe('the time a question may take', () => {
  /** A server that sends the headers and the start of a body, and then nothing, ever. */
  async function stalling(status: number) {
    let closed = 0;
    const server = createServer((_request, response) => {
      response.writeHead(status, { 'content-type': 'application/json', 'retry-after': '7' });
      response.write('{"summary":[');
      response.on('close', () => closed++);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const { port } = server.address() as AddressInfo;
    const toServer: typeof globalThis.fetch = (_url, init) => fetch(`http://127.0.0.1:${port}/`, init);
    return { toServer, closed: () => closed, stop: () => (server.closeAllConnections(), server.close()) };
  }

  it.each([200, 401, 403, 429])('covers the reading of the body, and lets go of the connection: %i', async (status) => {
    const server = await stalling(status);
    try {
      const started = Date.now();
      await expect(metricsApi({ token: TOKEN, fetch: server.toServer, patience: 300 })({})).rejects.toMatchObject({ code: 'timeout' });
      expect(Date.now() - started).toBeLessThan(3000);
      await vi.waitFor(() => expect(server.closed()).toBe(1));
    } finally {
      server.stop();
    }
  });

  it('ends a question whose fetch never comes back at all, whatever the fetch does with its signal', async () => {
    const never: typeof globalThis.fetch = () => new Promise(() => {});
    await expect(metricsApi({ token: TOKEN, fetch: never, patience: 50 })({})).rejects.toMatchObject({ code: 'timeout' });
  });
});

describe('how many questions are asked', () => {
  /** An API that takes a moment, and notes how many questions were out at once. */
  function counting(answer: typeof globalThis.fetch = fakeMetrics(() => quiet(NOW))) {
    const seen = { out: 0, most: 0, asked: 0, zones: new Set<string>() };
    const fetch: typeof globalThis.fetch = async (url, init) => {
      seen.asked++;
      seen.most = Math.max(seen.most, ++seen.out);
      const zone = JSON.parse(String(init!.body)).calendarBucket?.timezone;
      if (zone) seen.zones.add(zone);
      await pause(1);
      seen.out--;
      return answer(url, init);
    };
    return { fetch, seen };
  }

  it(`has ${AT_ONCE} out at once at most, however many ask`, async () => {
    const { fetch, seen } = counting();
    const handler = live(fetch);
    const zones = Intl.supportedValuesOf('timeZone').slice(0, 50);
    const answers = await Promise.all(zones.map((zone) => get(handler, `?tz=${zone}`)));
    expect(answers.map((r) => r.status)).toEqual(zones.map(() => 200));
    expect(seen.most).toBe(AT_ONCE);
    expect(seen.asked).toBe(50 * 14);
  });

  it('asks about a zone once, however its name is written', async () => {
    const { fetch, seen } = counting();
    const handler = live(fetch);
    const names = ['Asia/Kolkata', 'asia/kolkata', 'ASIA/KOLKATA', 'Asia/Calcutta', 'aSiA/cAlCuTtA', ''];
    const zones = await Promise.all(names.map(async (name) => (await (await get(handler, `?tz=${name}`)).json()).timeZone));
    expect(zones).toEqual(names.map(() => 'Asia/Kolkata'));
    expect(seen.asked).toBe(14);
    expect([...seen.zones]).toEqual(['Asia/Kolkata']);
  });

  it('keeps answers for a few zones only', async () => {
    const { fetch, seen } = counting();
    const handler = live(fetch);
    for (const zone of ['UTC', 'Europe/Paris', 'Europe/London', 'Asia/Tokyo']) await get(handler, `?tz=${zone}`);
    await get(handler, '?tz=UTC');
    expect(seen.asked).toBe(4 * 14);
    await get(handler, '?tz=America/New_York');
    await get(handler, '?tz=Europe/Paris');
    expect(seen.asked).toBe(6 * 14);
  });

  it('does not ask a refused token again for ten minutes, for any zone or part', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let now = NOW;
    const { fetch, seen } = counting(async () => new Response('{"error":{"code":"forbidden"}}', { status: 403 }));
    const handler = live(fetch, { now: () => now });
    const first = await get(handler);
    expect((await first.json()).error).toMatchObject({ code: 'token_refused', retryAfterSeconds: 600 });
    // The five that were out together, and none of those still waiting.
    expect(seen.asked).toBe(AT_ONCE);
    // The other four are let in before the clock is moved: a refusal counts from when it comes.
    await vi.waitFor(() => expect(seen.out).toBe(0));
    await pause(20);
    for (const query of ['', '?part=live', '?tz=Europe/Paris']) {
      now += 3 * 60_000;
      const again = await (await get(handler, query)).json();
      expect(again.error).toMatchObject({ code: 'token_refused', retryAfterSeconds: 600 - (now - NOW) / 1000, upstream: { status: 403, code: 'forbidden', invalidToken: false } });
    }
    expect(seen.asked).toBe(AT_ONCE);
    now = NOW + 10 * 60_000;
    await get(handler);
    expect(seen.asked).toBe(2 * AT_ONCE);
  });

  it('runs tasks in their turn, and frees a place also when one fails', async () => {
    const run = limiter(2);
    const order: number[] = [];
    let out = 0;
    let most = 0;
    const task = (n: number) => async () => {
      most = Math.max(most, ++out);
      await pause(2);
      order.push(n);
      out--;
      if (n % 2) throw new Error(`task ${n}`);
      return n;
    };
    const results = await Promise.allSettled([0, 1, 2, 3, 4, 5].map((n) => run(task(n))));
    expect(results.map((r) => r.status)).toEqual(['fulfilled', 'rejected', 'fulfilled', 'rejected', 'fulfilled', 'rejected']);
    expect(most).toBe(2);
    expect(order).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
