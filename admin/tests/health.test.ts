import { describe, expect, it, vi } from 'vitest';
import { toolPages } from '../../site/src/config/tools.ts';
import { LIVE } from '../../ops/src/address.ts';
import { SITE } from '../lib/config.js';
import { CHECKS, healthHandler } from '../lib/health.js';

const ADMIN = 'https://hushclerk-admin-surendras-projects-33d37bc6.vercel.app';
const get = (handler: (request: Request) => Promise<Response>, query = '') =>
  handler(new Request(`${ADMIN}/api/health${query}`, { headers: { host: new URL(ADMIN).host } }));
const expected = (url: string | URL | Request) => CHECKS.find(({ path }) => path === new URL(String(url)).pathname)!.expected;
const well = async (url: string | URL | Request) => new Response('', { status: expected(url) });

describe('the health of the public site', () => {
  it('is that of a fixed list: home, every tool page, pricing, privacy, the sitemap, and one that must be missing', () => {
    expect(CHECKS.map(({ path, expected }) => [path, expected])).toEqual([
      ['/', 200],
      ...toolPages.map(({ path }) => [path, 200]),
      ['/pricing/', 200],
      ['/privacy/', 200],
      ['/sitemap-index.xml', 200],
      ['/no-such-page-for-the-live-check/', 404],
    ]);
    expect(SITE).toBe(LIVE.origin);
  });

  it('asks for that list and for nothing that a request names', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(well);
    const response = await get(healthHandler({ fetch }), '?url=https://example.com/&path=//example.com/secret');
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex');
    expect(fetch.mock.calls.map(([url]) => String(url))).toEqual(CHECKS.map(({ path }) => `${SITE}${path}`));
    for (const [, init] of fetch.mock.calls) expect(init!.redirect).toBe('manual');
    const { site, results } = await response.json();
    expect(site).toBe(SITE);
    expect(results).toHaveLength(CHECKS.length);
    for (const result of results) expect(result).toMatchObject({ ok: true, status: result.expected, problem: null, ms: expect.any(Number) });
  });

  it('says what came back wrong, what was too slow and what could not be reached', async () => {
    const fetch: typeof globalThis.fetch = async (url, init) => {
      const { pathname } = new URL(String(url));
      if (pathname === '/') return new Response('', { status: 500 });
      if (pathname === '/pricing/') return new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason)));
      if (pathname === '/privacy/') throw new TypeError('fetch failed: getaddrinfo ENOTFOUND, and more of the inside');
      if (pathname === '/no-such-page-for-the-live-check/') return new Response('', { status: 200 });
      return well(url);
    };
    const { results } = await (await get(healthHandler({ fetch, patience: 20 }))).json();
    expect(results.filter(({ ok }: { ok: boolean }) => !ok)).toEqual([
      { path: '/', name: 'Home', expected: 200, status: 500, ms: expect.any(Number), ok: false, problem: null },
      { path: '/pricing/', name: 'Pricing', expected: 200, status: null, ms: null, ok: false, problem: 'timeout' },
      { path: '/privacy/', name: 'Privacy', expected: 200, status: null, ms: null, ok: false, problem: 'unreachable' },
      { path: '/no-such-page-for-the-live-check/', name: 'An address that does not exist', expected: 404, status: 200, ms: expect.any(Number), ok: false, problem: null },
    ]);
    expect(JSON.stringify(results)).not.toContain('ENOTFOUND');
  });

  it('asks the site again only after 25 seconds', async () => {
    let now = 0;
    const fetch = vi.fn<typeof globalThis.fetch>(well);
    const handler = healthHandler({ fetch, now: () => now });
    await get(handler);
    now = 24_000;
    await get(handler);
    expect(fetch).toHaveBeenCalledTimes(CHECKS.length);
    now = 26_000;
    await get(handler);
    expect(fetch).toHaveBeenCalledTimes(2 * CHECKS.length);
  });
});
