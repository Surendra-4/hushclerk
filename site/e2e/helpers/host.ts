import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { constants as http2, createSecureServer } from 'node:http2';
import type { Http2ServerRequest, Http2ServerResponse, ServerHttp2Session } from 'node:http2';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants } from 'node:zlib';
import { test as base } from './test';

/**
 * The built site, handed out as its host on the web hands it out: text goes compressed, and everything
 * over one connection (HTTP/2), so that many small files cost one wait and not one each. The preview server
 * the other tests use does neither, and over a slow network a page would take twice as long as it does for
 * a visitor. This one also notes what was asked for, and can keep an answer back or break it off.
 */

const dist = fileURLToPath(new URL('../../dist/', import.meta.url));

const TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.xml': 'application/xml',
};

/** What the host compresses. The fonts and the pictures are compressed in themselves, and the samples go as they are. */
const COMPRESSED = new Set(['.css', '.html', '.js', '.json', '.md', '.svg', '.txt', '.xml']);

export interface Asked {
  path: string;
  /** What asked for it, in the browser's words: 'document', 'style', 'script', 'font', 'worker', 'empty' for a fetch. */
  by: string;
  /** Whether a worker asked, which no page waits for. */
  fromWorker: boolean;
  /** Whether there was such a file. */
  found: boolean;
  /** In bytes, as it went over the network and as it is. */
  sent: number;
  whole: number;
}

export interface Host {
  origin: string;
  asked: readonly Asked[];
  /** Keeps back whatever `matches` until the function it returns is called. */
  hold: (matches: RegExp) => () => void;
  /** Ends the connection halfway through whatever `matches`. */
  breakOff: (matches: RegExp) => void;
  close: () => Promise<void>;
}

const packed = new Map<string, { sent: Buffer; whole: number; type: string; encoding?: string } | null>();

/** A file of the built site as it is sent, or null when there is none at that address. */
async function fileAt(path: string) {
  const known = packed.get(path);
  if (known !== undefined) return known;
  const file = normalize(join(dist, path.endsWith('/') ? `${path}index.html` : path));
  const kind = extname(file);
  let answer: { sent: Buffer; whole: number; type: string; encoding?: string } | null = null;
  try {
    if (!file.startsWith(dist.endsWith(sep) ? dist : dist + sep)) throw new Error('Outside the site');
    const bytes = await readFile(file);
    const type = TYPES[kind] ?? 'application/octet-stream';
    answer = COMPRESSED.has(kind)
      ? {
          sent: brotliCompressSync(bytes, { params: { [constants.BROTLI_PARAM_QUALITY]: 5, [constants.BROTLI_PARAM_SIZE_HINT]: bytes.length } }),
          whole: bytes.length,
          type,
          encoding: 'br',
        }
      : { sent: bytes, whole: bytes.length, type };
  } catch {
    // No such file: the host answers with the page for an unknown address.
  }
  packed.set(path, answer);
  return answer;
}

try {
  execFileSync('openssl', ['version'], { stdio: 'ignore' });
} catch {
  // Said once, as the file is read, and not by each of the tests that would fail for want of it.
  throw new Error(
    'The tests of the site over a slow network need the program “openssl”, which this machine does not have. ' +
      'Their server speaks HTTP/2, as the real host does, browsers speak that over a secured connection only, and openssl makes the certificate for it. ' +
      'Install it, or leave out slow-network.spec.ts and early-visitor.spec.ts.',
  );
}

let certificate: { key: Buffer; cert: Buffer } | undefined;

/** Browsers speak HTTP/2 over a secured connection only. This secures it for the run, and is trusted by nobody else. */
function ownCertificate(): { key: Buffer; cert: Buffer } {
  if (certificate === undefined) {
    const folder = mkdtempSync(join(tmpdir(), 'hushclerk-host-'));
    const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
    const curve = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1'];
    execFileSync('openssl', ['req', '-x509', ...curve, '-nodes', '-keyout', key, '-out', cert, '-days', '2', '-subj', '/CN=127.0.0.1'], {
      stdio: 'ignore',
    });
    certificate = { key: readFileSync(key), cert: readFileSync(cert) };
    rmSync(folder, { recursive: true });
  }
  return certificate;
}

async function startHost(): Promise<Host> {
  const asked: Asked[] = [];
  const held = new Map<RegExp, Promise<void>>();
  const broken = new Set<RegExp>();

  const answer = async (request: Http2ServerRequest, response: Http2ServerResponse): Promise<void> => {
    const path = decodeURIComponent(new URL(request.url, 'https://host').pathname);
    for (const [matches, released] of held) if (matches.test(path)) await released;
    const found = await fileAt(path);
    const file = found ?? (await fileAt('/404.html'));
    if (file === null) throw new Error('The site is not built');
    asked.push({
      path,
      by: String(request.headers['sec-fetch-dest'] ?? ''),
      fromWorker: /\.worker[^/]*\.js$/.test(String(request.headers.referer ?? '')),
      found: found !== null,
      sent: file.sent.length,
      whole: file.whole,
    });
    response.writeHead(found === null ? 404 : 200, {
      'Content-Type': file.type,
      'Content-Length': file.sent.length,
      'Cache-Control': path.startsWith('/_astro/') ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
      ...(file.encoding === undefined ? {} : { 'Content-Encoding': file.encoding }),
    });
    if ([...broken].some((matches) => matches.test(path))) {
      response.write(file.sent.subarray(0, Math.floor(file.sent.length / 2)), () => response.stream.close(http2.NGHTTP2_INTERNAL_ERROR));
      return;
    }
    response.end(file.sent);
  };

  const server = createSecureServer(ownCertificate(), (request, response) => {
    answer(request, response).catch(() => response.stream.close(http2.NGHTTP2_INTERNAL_ERROR));
  });
  const sessions = new Set<ServerHttp2Session>();
  server.on('session', (session) => {
    sessions.add(session);
    session.on('close', () => sessions.delete(session));
    // A browser that is closed breaks its connection off.
    session.on('error', () => {});
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    origin: `https://127.0.0.1:${(server.address() as AddressInfo).port}`,
    asked,
    hold: (matches) => {
      let release = (): void => {};
      held.set(matches, new Promise((resolve) => (release = resolve)));
      return () => {
        held.delete(matches);
        release();
      };
    },
    breakOff: (matches) => {
      broken.add(matches);
    },
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        for (const session of sessions) session.destroy();
      }),
  };
}

/** `test`, with the site from the host above in place of the preview server. */
export const test = base.extend<{ host: Host }>({
  // The pattern is empty because this one builds on no other, and Playwright reads it to know.
  host: async ({}, use) => {
    const host = await startHost();
    await use(host);
    await host.close();
  },
  baseURL: async ({ host }, use) => {
    await use(host.origin);
  },
  ignoreHTTPSErrors: true,
});

export { expect } from './test';
