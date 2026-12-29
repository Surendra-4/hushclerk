import { once } from 'node:events';
import { request, type RequestOptions, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { start } from '../scripts/dev-server.mjs';

let server: Server | undefined;
afterEach(() => server?.close());

async function asked(allowLocalHost: boolean, path: string, clockOffset?: number) {
  server = start({ port: 0, allowLocalHost, clockOffset });
  await once(server, 'listening');
  const { address, port } = server.address() as AddressInfo;
  expect(address).toBe('127.0.0.1');
  return fetch(`http://127.0.0.1:${port}${path}`);
}

describe('the server for a developer’s machine', () => {
  it.each(['/api/stats', '/api/health'])('keeps the guard as it is on Vercel unless it is told otherwise: %s', async (path) => {
    const response = await asked(false, path);
    expect([response.status, await response.text()]).toEqual([404, '']);
  });

  it('lets this machine in with --allow-local-host, and serves the page under the policy of vercel.json', async () => {
    const response = await asked(true, '/api/stats');
    expect(response.status).toBe(200);
    expect((await response.json()).mode).toBe('live');
    const page = await fetch(new URL('/', response.url));
    expect(page.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await page.text()).toContain('<title>Hushclerk admin</title>');
  });

  /** The status and body of a request written as it is, such as one that names another host. */
  const sent = (port: string, options: RequestOptions) =>
    new Promise<[number, string]>((resolve, reject) => {
      request({ host: '127.0.0.1', port, ...options }, (response) => {
        let body = '';
        response.on('data', (part) => (body += part));
        response.on('end', () => resolve([response.statusCode!, body]));
      })
        .on('error', reject)
        .end();
    });

  it('refuses a request it cannot make anything of, and goes on serving', async () => {
    const first = await asked(true, '/api/stats');
    const { port } = new URL(first.url);
    expect((await sent(port, { method: 'TRACE', path: '/api/stats' }))[0]).toBe(400);
    expect((await sent(port, { path: '/api/stats', headers: { host: 'a b' } }))[0]).toBe(404);
    expect((await sent(port, { path: '//evil.example/api/stats' }))[0]).toBe(404);
    expect((await sent(port, { path: '/api/stats' }))[0]).toBe(200);
  });

  it('serves the page under the short name that the project keeps, and no figures', async () => {
    const first = await asked(true, '/api/stats');
    const { port } = new URL(first.url);
    const headers = { host: 'hushclerk-admin.vercel.app' };
    const [status, page] = await sent(port, { path: '/', headers });
    expect([status, page.includes('id="problem-elsewhere"')]).toEqual([200, true]);
    for (const path of ['/api/stats', '/api/health']) expect(await sent(port, { path, headers }), path).toEqual([404, '']);
  });

  it('keeps the machine’s time unless the browser tests give it another moment', async () => {
    const DAY = 86_400_000;
    for (const offset of [undefined, -40 * DAY]) {
      const { generatedAt } = await (await asked(true, '/api/stats', offset)).json();
      expect(Math.abs(Date.parse(generatedAt) - Date.now() - (offset ?? 0))).toBeLessThan(60_000);
      server!.close();
    }
  });

  it('serves nothing from outside public/', async () => {
    const response = await asked(true, '/..%2Flib%2Fconfig.js');
    expect(response.status).toBe(404);
  });
});
