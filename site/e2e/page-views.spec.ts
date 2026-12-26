import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { routes } from '../src/config/routes';
import { COUNTER_NOTES, COUNTER_SCRIPT, countedSite, serveCounted } from './helpers/counted-site';
import type { CountedServer } from './helpers/counted-site';
import { patience } from './helpers/patience';
import { expect, test } from './helpers/test';

/**
 * How the site counts its page views, and that it does not unless it is built to. That Vercel's own script,
 * which only Vercel can serve, does what the stand-in for it does here, is checked by hand on the real site.
 */

/** Every page there is, with the one for an unknown address. */
const everyPage = [...routes, '/no-such-page/'];

const scripts = (page: Page) => page.locator('script[src*="_vercel"]');
/** What is under it is checked in src/config/page-views.test.ts: the copy cannot be read here. */
const explanation = (page: Page) => page.getByRole('heading', { name: 'How page views are counted', level: 2 });

test.describe('the site as it is built without the setting', () => {
  test('has the counting script on no page and asks for nothing of the kind', async ({ page, requests }) => {
    for (const path of everyPage) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(scripts(page)).toHaveCount(0);
      expect(await page.evaluate(() => 'vaq' in window || 'va' in window)).toBe(false);
    }
    expect(requests.filter((url) => url.includes('_vercel'))).toEqual([]);
  });

  test('has no word of the counting script in any file', async () => {
    const dist = fileURLToPath(new URL('../dist', import.meta.url));
    const files = (await readdir(dist, { recursive: true })).filter((file) => /\.(?:html|js|css|txt|md|xml)$/.test(file));
    expect(files.length).toBeGreaterThan(everyPage.length);
    const found: string[] = [];
    for (const file of files) if ((await readFile(join(dist, file), 'utf8')).includes('_vercel')) found.push(file);
    expect(found).toEqual([]);
  });

  test('says nothing of counting on the privacy page', async ({ page }) => {
    await page.goto('/privacy/');
    await expect(explanation(page)).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText('Vercel');
  });
});

/** The same `test`, with the site that counts in place of the other: the pages must keep to that origin. */
const counted = test.extend<{ problems: string[] }, { server: CountedServer }>({
  server: [
    async ({}, use) => {
      const server = await serveCounted(await countedSite());
      await use(server);
      await server.close();
    },
    { scope: 'worker', timeout: 300_000 * patience },
  ],
  baseURL: async ({ server }, use) => {
    server.asked.length = 0;
    server.notes.length = 0;
    await use(server.origin);
  },
  // The policy of the page would refuse a script or a connection it does not allow, and say so here.
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error' && !message.text().includes('404')) problems.push(message.text());
      });
      page.on('pageerror', (error) => problems.push(error.message));
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

counted.describe('the site built with PUBLIC_ANALYTICS=vercel', () => {
  const forCounting = ({ asked }: CountedServer): string[] => asked.filter((request) => request.includes('_vercel'));

  counted('has the script once on every page, and sends one note for each', async ({ page, server }) => {
    for (const [index, path] of everyPage.entries()) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(scripts(page)).toHaveCount(1);
      await expect(scripts(page)).toHaveAttribute('src', COUNTER_SCRIPT);
      await expect.poll(() => server.notes.length, path).toBe(index + 1);
      expect(server.notes.at(-1)).toEqual({ o: `${server.origin}${path}`, sv: '0.0.0', r: '' });
    }
    // The browser may keep the script from one page to the next, and never asks for anything else of the kind.
    expect(new Set(forCounting(server))).toEqual(new Set([`GET ${COUNTER_SCRIPT}`, `POST ${COUNTER_NOTES}`]));
  });

  counted('leaves out what follows the address of the page', async ({ page, server }) => {
    await page.goto('/privacy/?for=someone@example.com#saved', { waitUntil: 'networkidle' });
    await expect.poll(() => server.notes).toEqual([expect.objectContaining({ o: `${server.origin}/privacy/` })]);
  });

  counted('sends nothing more while a tool works, when its tab is hidden or when the visitor leaves', async ({ page, server }) => {
    await page.goto('/xer-viewer/', { waitUntil: 'networkidle' });
    await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
    await expect.poll(() => server.notes.length).toBe(1);
    await page.getByRole('button', { name: /^Try (a )?sample/ }).click();
    await expect(page.locator('.workspace')).toBeVisible();
    const before = server.asked.length;
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(1000);
    await page.goto('about:blank');
    await page.waitForTimeout(500);
    expect(server.asked.slice(before)).toEqual([]);
  });

  counted('sets no cookie and keeps nothing in the browser for it', async ({ page, context, server }) => {
    await page.goto('/privacy/', { waitUntil: 'networkidle' });
    await expect.poll(() => server.notes.length).toBe(1);
    expect(await context.cookies()).toEqual([]);
    expect(await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)])).toEqual([]);
  });

  for (const [signal, name, value] of [
    ['Global Privacy Control', 'globalPrivacyControl', true],
    ['Do Not Track', 'doNotTrack', '1'],
  ] as const) {
    counted(`leaves out whoever has switched on ${signal}`, async ({ page, server }) => {
      await page.addInitScript(
        ([property, set]) => {
          Object.defineProperty(Navigator.prototype, property, { get: () => set, configurable: true });
        },
        [name, value] as const,
      );
      for (const path of everyPage) {
        await page.goto(path, { waitUntil: 'networkidle' });
        await expect(scripts(page)).toHaveCount(0);
      }
      expect(forCounting(server)).toEqual([]);
    });
  }

  counted('says on the privacy page how it counts', async ({ page }) => {
    await page.goto('/privacy/');
    await expect(explanation(page)).toBeVisible();
    await expect(page.locator('main')).toContainText('switch on Global Privacy Control or Do Not Track in your browser');
  });
});
