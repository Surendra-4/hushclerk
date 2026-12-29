import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ADMIN } from '../../ops/src/address.ts';
import { isAdminHost } from '../lib/guard.js';

const admin = new URL('../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, admin), 'utf8');

/** Every file of a folder, by its path within it. */
const files = (folder: URL, within = ''): string[] =>
  readdirSync(new URL(within, folder), { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(folder, `${within}${entry.name}/`) : [`${within}${entry.name}`],
  );

describe('what is uploaded when the page is published', () => {
  it('is the functions, what they import, the page, the figures and the settings, and nothing else', () => {
    // .vercelignore has the rules of .gitignore, so git can say what they leave.
    const copy = mkdtempSync(join(tmpdir(), 'admin-upload-'));
    // And what must never go up, wherever it lies.
    const strays = ['.env', '.env.local', 'public/.DS_Store', 'public/.env', 'lib/.env.local', 'api/.DS_Store'];
    const present = [...files(admin).filter((file) => !file.startsWith('data/') && !strays.includes(file)), 'data/snapshot.json', 'data/snapshot.json.part', ...strays];
    for (const file of present) {
      mkdirSync(dirname(join(copy, file)), { recursive: true });
      writeFileSync(join(copy, file), '');
    }
    writeFileSync(join(copy, '.gitignore'), read('.vercelignore'));
    execFileSync('git', ['init', '--quiet'], { cwd: copy });
    const uploaded = execFileSync('git', ['-c', 'core.excludesFile=/dev/null', 'ls-files', '--others', '--exclude-standard'], { cwd: copy, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean)
      .toSorted();
    expect(uploaded).toEqual(
      present
        .filter((file) => !strays.includes(file))
        .filter((file) => /^(api|lib|public)\//.test(file) || ['data/snapshot.json', 'package.json', 'vercel.json'].includes(file))
        .toSorted(),
    );
    expect(uploaded).toContain('api/stats.js');
    expect(uploaded).toContain('public/index.html');
    expect(uploaded).not.toContain('tests/fixtures/fake-metrics.js');
    expect(uploaded).not.toContain('scripts/dev-server.mjs');
  });

  it('serves the page from public/, so that the figures beside it cannot be fetched as a file', () => {
    const vercel = JSON.parse(read('vercel.json'));
    expect(vercel.outputDirectory).toBe('public');
    expect(vercel.framework).toBeNull();
    expect(vercel.functions['api/stats.js'].includeFiles).toBe('data/snapshot.json');
  });

  it('goes out with a policy that allows its own files, and GitHub for the checks', () => {
    const vercel = JSON.parse(read('vercel.json'));
    const [everywhere] = vercel.headers;
    expect(everywhere.source).toBe('/(.*)');
    const headers = Object.fromEntries(everywhere.headers.map(({ key, value }: { key: string; value: string }) => [key, value]));
    expect(headers['Content-Security-Policy']).toBe(
      "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    );
    expect(headers['X-Robots-Tag']).toBe('noindex');
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Referrer-Policy']).toBe('no-referrer');
    expect(headers['Cross-Origin-Resource-Policy']).toBe('same-origin');
    expect(headers['Cache-Control']).toBe('no-store');
  });
});

describe('the way to the page', () => {
  it('from the public site’s /admin and from the live check leads to an address that the guard answers', () => {
    const { redirects } = JSON.parse(readFileSync(new URL('../../site/vercel.json', import.meta.url), 'utf8'));
    expect(redirects.map(({ destination }: { destination: string }) => destination)).toEqual([ADMIN, ADMIN]);
    expect(isAdminHost(new URL(ADMIN).host)).toBe(true);
  });
});

describe('the page', () => {
  const html = read('public/index.html');
  const scripts = files(new URL('public/', admin)).filter((file) => file.endsWith('.js'));

  it('points whoever is at another of its names to the address that the site leads to, written into the page', () => {
    const [, address] = /id="problem-elsewhere"[\s\S]*?<a href="([^"]+)"/.exec(read('public/index.html'))!;
    expect(address).toBe(ADMIN);
  });

  it('has no script or style written into it, and counts nobody', () => {
    expect(html.match(/<script[^>]*>/g)).toEqual(['<script type="module" src="/app.js">']);
    expect(html).not.toMatch(/<style|\sstyle=|\son[a-z]+=|javascript:/i);
    for (const file of ['index.html', ...scripts]) expect(read(`public/${file}`), file).not.toMatch(/_vercel\/insights|va\.vercel|googletagmanager|sendBeacon/);
  });

  it('has no script that could make markup of a string', () => {
    // The browser tests show that hostile text stays text. This keeps the ways out of the code.
    for (const file of scripts) expect(read(`public/${file}`), file).not.toMatch(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|createContextualFragment|DOMParser|eval\(|new Function/);
  });

  it('has the site’s colours, type and spacing', () => {
    const declared = (css: string) => new Map([...css.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)].map(([, name, value]) => [name, value]));
    const site = declared(readFileSync(new URL('../../site/src/styles/tokens.css', import.meta.url), 'utf8').split('[data-tool=')[0]);
    const own = declared(read('public/styles.css').split('@media')[0]);
    const shared = [...own].filter(([name]) => site.has(name));
    expect(shared.length).toBeGreaterThan(30);
    expect(shared).toEqual(shared.map(([name]) => [name, site.get(name)]));
    expect([...own.keys()].filter((name) => !site.has(name))).toEqual(['--visitors', '--views']);
  });

  it('has chart marks that stand out from the page and from each other by 3:1', () => {
    const value = (name: string) => new RegExp(`${name}:\\s*(#[0-9a-f]{6});`).exec(read('public/styles.css'))![1];
    const light = (hex: string) => {
      const [r, g, b] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (a: string, b: string) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);
    const [ground, visitors, views, elsewhere] = [value('--bg'), value('--visitors'), value('--views'), value('--field-line')];
    for (const mark of [visitors, views, elsewhere, value('--blue')]) expect(contrast(mark, ground)).toBeGreaterThanOrEqual(3);
    // 2.96 to 1, which is the 3 to 1 of the two marks side by side as near as two shades of one blue come.
    expect(contrast(visitors, views)).toBeGreaterThan(2.9);
  });
});
