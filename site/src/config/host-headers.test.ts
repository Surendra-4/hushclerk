import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import config from '../../astro.config';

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
  headers: { source: string; headers: { key: string; value: string }[] }[];
}

const vercel = JSON.parse(read('vercel.json')) as VercelConfig;

describe('the settings of the hosts', () => {
  it('send the same headers with every path, on Vercel as on the hosts that read _headers', () => {
    const { '/*': everywhere = [], ...elsewhere } = headersFile();
    expect(elsewhere).toEqual({});
    expect(everywhere).not.toEqual([]);

    expect(vercel.headers.map(({ source }) => source)).toEqual(['/(.*)']);
    const onVercel = vercel.headers.flatMap(({ headers }) => headers.map(({ key, value }): Header => [key, value]));
    expect(inOrder(onVercel)).toEqual(inOrder(everywhere));
  });

  it('end addresses with a slash, as the site itself does', () => {
    expect(vercel.trailingSlash).toBe(config.trailingSlash === 'always');
  });
});
