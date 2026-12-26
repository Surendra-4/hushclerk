import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { LicenseKeyPair } from '@odt/license';
import { testKeyFile } from './licence';
import { patience } from './patience';

const siteFolder = fileURLToPath(new URL('../..', import.meta.url));

/** Where Vercel puts its script. Written out here too, since only Vercel can say that it is right. */
export const COUNTER_SCRIPT = '/_vercel/insights/script.js';

/** Where the note about a page view goes, as the script works it out from its own address. */
export const COUNTER_NOTES = '/_vercel/insights/view';

async function build(folder: string): Promise<void> {
  // The same keys as the site without the setting, so that the setting is all there is between the two.
  const { publicKey } = JSON.parse(await readFile(testKeyFile, 'utf8')) as LicenseKeyPair;
  const building = spawn('npx', ['astro', 'build', '--outDir', folder], {
    cwd: siteFolder,
    stdio: 'ignore',
    env: { ...process.env, PUBLIC_LICENSE_PUBLIC_KEY: publicKey, PUBLIC_ANALYTICS: 'vercel' },
  });
  const code = await new Promise((resolve) => building.on('exit', resolve));
  if (code !== 0) throw new Error(`The site that counts its page views could not be built: astro build ended with ${String(code)}`);
}

const exists = (path: string): Promise<boolean> => stat(path).then(() => true, () => false);

/**
 * The site built as it is where its page views are counted, once for each run of the tests: the first worker
 * to ask builds it, and the others wait. A run is told by the licence keys that were made for it.
 */
export async function countedSite(): Promise<string> {
  const { mtimeMs } = await stat(testKeyFile);
  const parent = dirname(testKeyFile);
  const name = `counted-site-${Math.round(mtimeMs)}`;
  const folder = join(parent, name);
  const [finished, failed] = [join(folder, '.finished'), join(folder, '.failed')];
  // Making a folder without `recursive` fails for everyone but the first.
  const first = await mkdir(folder).then(() => true, () => false);
  if (first) {
    const earlier = (await readdir(parent)).filter((entry) => entry.startsWith('counted-site-') && entry !== name);
    for (const entry of earlier) await rm(join(parent, entry), { recursive: true, force: true });
    try {
      await build(join(folder, 'dist'));
    } catch (error) {
      await writeFile(failed, '');
      throw error;
    }
    await writeFile(finished, '');
  }
  const deadline = Date.now() + 240_000 * patience;
  while (!(await exists(finished))) {
    if (await exists(failed)) throw new Error('Another worker could not build the site that counts its page views');
    if (Date.now() > deadline) throw new Error('The site that counts its page views took too long to build');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return join(folder, 'dist');
}

/**
 * What Vercel's script does, in a few lines of our own: it takes the calls that wait in the queue, asks
 * "beforeSend" about every note, and sends none where the answer is null. It tries to send another whenever
 * the address of the page changes, and more often than the real one: that one leaves out a change after "#",
 * and a tab that is hidden. The real one sends nothing at all from a browser that a test drives.
 */
const standInScript = `(() => {
  let change = (note) => note;
  window.va = (name, value) => {
    if (name === 'beforeSend') change = value;
  };
  for (const call of window.vaq ?? []) window.va(...call);
  window.tried = 0;
  const send = () => {
    window.tried += 1;
    const note = change({ type: 'pageview', url: location.href });
    if (note === null) return;
    const body = JSON.stringify({ o: note.url, sv: '0.0.0', r: document.referrer });
    void fetch('${COUNTER_NOTES}', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' }, body });
  };
  send();
  const push = history.pushState.bind(history);
  history.pushState = (...entry) => {
    push(...entry);
    send();
  };
  for (const type of ['popstate', 'hashchange']) addEventListener(type, send);
  document.addEventListener('visibilitychange', send);
})()`;

const types: Readonly<Record<string, string>> = {
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2',
};

export interface CountedServer {
  origin: string;
  /** Every request but those for what the build itself wrote into _astro, in order: "GET /privacy/". */
  asked: string[];
  /** What each note about a page view held. */
  notes: unknown[];
  close: () => Promise<void>;
}

/**
 * Serves the site in `folder` to this machine alone, and with it what Vercel puts at a site's address. The
 * policy each page carries holds here as well.
 */
export async function serveCounted(folder: string): Promise<CountedServer> {
  const asked: string[] = [];
  const notes: unknown[] = [];

  const answer = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    if (!pathname.startsWith('/_astro/')) asked.push(`${request.method ?? ''} ${pathname}`);
    const send = (status: number, type: string, body: string | Buffer): void => {
      // As vercel.json has it. Without it a note would name the page of this site that led to the next.
      response.writeHead(status, { 'Content-Type': type, 'Referrer-Policy': 'no-referrer' }).end(body);
    };
    if (pathname === COUNTER_SCRIPT) return send(200, 'application/javascript; charset=utf-8', standInScript);
    if (pathname === COUNTER_NOTES) {
      const parts: Buffer[] = [];
      for await (const part of request) parts.push(part as Buffer);
      notes.push(JSON.parse(Buffer.concat(parts).toString()));
      return send(200, 'text/plain', 'OK');
    }
    const file = join(folder, decodeURIComponent(pathname.endsWith('/') ? `${pathname}index.html` : pathname));
    if (await exists(file)) return send(200, types[extname(file)] ?? 'application/octet-stream', await readFile(file));
    return send(404, 'text/html; charset=utf-8', await readFile(join(folder, '404.html')));
  };

  const server = createServer((request, response) => {
    answer(request, response).catch((error: unknown) => response.destroy(error as Error));
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://127.0.0.1:${port}`,
    asked,
    notes,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
