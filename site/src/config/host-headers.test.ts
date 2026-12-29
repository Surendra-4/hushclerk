import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '../../astro.config';
import { ADMIN } from '../../../ops/src/address';

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

type Header = [name: string, value: string];

/** Sorted, and with the names in lower case, since neither makes a difference to a browser. */
const inOrder = (headers: Header[]): Header[] =>
  headers.map(([name, value]): Header => [name.toLowerCase(), value]).sort(([a], [b]) => a.localeCompare(b));

/** The headers of public/_headers by path: a path starts its line, and its headers stand indented under it. */
function headersFile(): Record<string, Header[]> {
  const byPath: Record<string, Header[]> = {};
  let path = '';
  for (const line of read('public/_headers').split('\n')) {
    if (line.trim() === '' || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) {
      path = line.trim();
      byPath[path] = [];
      continue;
    }
    const colon = line.indexOf(':');
    byPath[path]?.push([line.slice(0, colon).trim(), line.slice(colon + 1).trim()]);
  }
  return byPath;
}

interface VercelConfig {
  trailingSlash: boolean;
  redirects: { source: string; destination: string; permanent: boolean }[];
  headers: { source: string; has?: unknown; headers: { key: string; value: string }[] }[];
}

const vercel = JSON.parse(read('vercel.json')) as VercelConfig;

/** The file whose headers name the country it was asked for from. Of these hosts only Vercel can say that. */
const COUNTRY_FILE = '/country.txt';

describe('the settings of the hosts', () => {
  it('send the same headers with every path, on Vercel as on the hosts that read _headers', () => {
    const { '/*': everywhere = [], ...elsewhere } = headersFile();
    expect(everywhere).not.toEqual([]);

    const shared = vercel.headers.filter(({ source }) => source !== COUNTRY_FILE);
    // No condition of any kind, "has" or "missing": these headers go out with every answer.
    expect(shared.map((rule) => Object.keys(rule).toSorted())).toEqual(shared.map(() => ['headers', 'source']));
    const onVercel = shared.map(({ source, headers }): [string, Header[]] => [
      source.replace(/\/\(\.\*\)$/, '/*'),
      inOrder(headers.map(({ key, value }): Header => [key, value])),
    ]);
    expect(onVercel).toEqual([
      ['/*', inOrder(everywhere)],
      ...Object.entries(elsewhere).map(([path, headers]) => [path, inOrder(headers)]),
    ]);
  });

  it('let browsers keep only files named after their content, give two files their type, and keep copies out of search results', () => {
    const { '/*': _everywhere, ...elsewhere } = headersFile();
    expect(elsewhere).toEqual({
      '/_astro/*': [['Cache-Control', 'public, max-age=31536000, immutable']],
      '/llms.txt': [['Content-Type', 'text/plain; charset=utf-8']],
      '/pricing.md': [
        ['Content-Type', 'text/markdown; charset=utf-8'],
        ['X-Robots-Tag', 'noindex'],
      ],
      '/samples/*': [['X-Robots-Tag', 'noindex']],
    });
  });

  it('name the country of whoever asks for country.txt, on Vercel alone and with that file alone', () => {
    expect(vercel.headers.filter(({ source }) => source === COUNTRY_FILE)).toEqual([
      {
        source: COUNTRY_FILE,
        headers: [
          { key: 'Cache-Control', value: 'no-store' },
          { key: 'X-Robots-Tag', value: 'noindex' },
        ],
      },
      {
        source: COUNTRY_FILE,
        // Vercel puts what the pattern names in place of ":country".
        has: [{ type: 'header', key: 'x-vercel-ip-country', value: '(?<country>[A-Z]{2})' }],
        headers: [{ key: 'X-Country', value: ':country' }],
      },
    ]);
    expect(Object.keys(headersFile())).not.toContain(COUNTRY_FILE);
    expect(read(`public${COUNTRY_FILE}`)).toMatch(/^.+\n$/);
  });

  it('lead from /admin, with or without its slash, to the admin page, and only for now', () => {
    // Temporary, so that no browser goes on with the old address when the page moves.
    expect(vercel.redirects).toEqual(['/admin', '/admin/'].map((source) => ({ source, destination: ADMIN, permanent: false })));
  });

  it('end addresses with a slash, as the site itself does', () => {
    expect(vercel.trailingSlash).toBe(config.trailingSlash === 'always');
  });
});
