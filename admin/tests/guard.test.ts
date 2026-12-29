import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { guarded, isAdminHost, json } from '../lib/guard.js';

const ADMIN = 'hushclerk-admin-surendras-projects-33d37bc6.vercel.app';

describe('the addresses the figures are served under', () => {
  it.each([
    ADMIN,
    'hushclerk-admin-d2zmk1s6e-surendras-projects-33d37bc6.vercel.app',
    'hushclerk-admin-git-main-surendras-projects-33d37bc6.vercel.app',
    ADMIN.toUpperCase(),
  ])('takes in %s', (host) => {
    expect(isAdminHost(host)).toBe(true);
  });

  it.each([
    // Domains that somebody could add to the project, which Vercel's sign-in would not cover.
    'hushclerk-admin.vercel.app',
    'admin.hushclerk.com',
    'hushclerk.vercel.app',
    'localhost',
    '127.0.0.1:47400',
    '',
    // Addresses that only look like the admin page's.
    `${ADMIN}.example.com`,
    `x${ADMIN}`,
    `${ADMIN}:443`,
    'hushclerk-admin-a.example.com-surendras-projects-33d37bc6.vercel.app',
    'hushclerk-admin-surendras-projects-33d37bc6xvercel.app',
    'hushclerk-admin-surendras-projects-00000000.vercel.app',
    'other-admin-surendras-projects-33d37bc6.vercel.app',
  ])('keeps out "%s"', (host) => {
    expect(isAdminHost(host)).toBe(false);
  });
});

/** Both functions as Vercel runs them: their default settings, every method the files export. */
describe.each(['stats', 'health'])('api/%s', (name) => {
  const upstream = vi.fn(async () => new Response('{}'));
  let methods: Record<string, (request: Request) => Promise<Response>>;
  beforeAll(async () => {
    vi.stubGlobal('fetch', upstream);
    vi.stubEnv('VERCEL_STATS_TOKEN', 'not a real one');
    vi.resetModules();
    methods = { ...(await import(`../api/${name}.js`)) };
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('exports every method, so that each goes through the guard', () => {
    expect(Object.keys(methods).toSorted()).toEqual(['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT']);
  });

  it('answers 404 with nothing in it under any other address, to every method, and asks nobody anything', async () => {
    for (const [method, handle] of Object.entries(methods)) {
      for (const host of ['hushclerk-admin.vercel.app', 'admin.hushclerk.com', 'hushclerk.vercel.app']) {
        const response = await handle(new Request(`https://${host}/api/${name}`, { method }));
        expect([method, host, response.status, await response.text()]).toEqual([method, host, 404, '']);
        expect(response.headers.get('cache-control')).toBe('no-store');
        expect(response.headers.get('x-robots-tag')).toBe('noindex');
      }
    }
    expect(upstream).not.toHaveBeenCalled();
  });

  it('answers 405 with nothing in it to anything but a GET', async () => {
    for (const [method, handle] of Object.entries(methods)) {
      if (method === 'GET') continue;
      const response = await handle(new Request(`https://${ADMIN}/api/${name}`, { method, headers: { host: ADMIN } }));
      expect([method, response.status, await response.text()]).toEqual([method, 405, '']);
      expect(response.headers.get('allow')).toBe('GET');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('x-robots-tag')).toBe('noindex');
    }
    expect(upstream).not.toHaveBeenCalled();
  });
});

describe('the guard', () => {
  const answer = guarded(async () => json({ secret: 'figures' }));

  it('goes by the Host header, which is what Vercel routes a request by', async () => {
    const throughAnotherDomain = new Request(`https://${ADMIN}/api/stats`, { headers: { host: 'admin.hushclerk.com' } });
    expect((await answer(throughAnotherDomain)).status).toBe(404);
    const throughItsOwn = new Request('http://internal/api/stats', { headers: { host: ADMIN } });
    expect((await answer(throughItsOwn)).status).toBe(200);
  });

  it('gives nothing to a request without a Host header, whatever its address says', async () => {
    const response = await answer(new Request(`https://${ADMIN}/api/stats`));
    expect([response.status, await response.text()]).toEqual([404, '']);
  });

  it('turns a fault in a function into an answer that says nothing of it', async () => {
    const failing = guarded(async () => {
      throw new Error('Bearer a-made-up-token was refused at /var/task/lib/stats.js:1');
    });
    const response = await failing(new Request(`https://${ADMIN}/api/stats`, { headers: { host: ADMIN } }));
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: { code: 'internal', message: 'The function failed.' } });
    expect(response.headers.get('cache-control')).toBe('no-store');
  });
});
