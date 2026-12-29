import { once } from 'node:events';
import { request, type RequestOptions, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { start } from '../scripts/dev-server.mjs';

let server: Server | undefined;
afterEach(() => server?.close());

async function asked(allowLocalHost: boolean, path: string) {
  server = start({ port: 0, allowLocalHost });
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

  it('refuses a request it cannot make anything of, and goes on serving', async () => {
    const first = await asked(true, '/api/stats');
    const { port } = new URL(first.url);
    const send = (options: RequestOptions) =>
      new Promise<number>((resolve, reject) => {
        request({ host: '127.0.0.1', port, ...options }, (response) => (response.resume(), resolve(response.statusCode!)))
          .on('error', reject)
          .end();
      });
    expect(await send({ method: 'TRACE', path: '/api/stats' })).toBe(400);
    expect(await send({ path: '/api/stats', headers: { host: 'a b' } })).toBe(404);
    expect(await send({ path: '//evil.example/api/stats' })).toBe(404);
    expect(await send({ path: '/api/stats' })).toBe(200);
  });

  it('serves nothing from outside public/', async () => {
    const response = await asked(true, '/..%2Flib%2Fconfig.js');
    expect(response.status).toBe(404);
  });
});
