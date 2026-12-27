import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { NOT_COUNTED_KEY } from '../src/config/not-counted';
import { routes } from '../src/config/routes';
import { brokenRules } from './helpers/axe';
import { COUNTER_NOTES, COUNTER_SCRIPT, countedSite, serveCounted } from './helpers/counted-site';
import type { CountedServer } from './helpers/counted-site';
import { keptData, only } from './helpers/kept-data';
import { pressTab, stopNow, tabTo } from './helpers/keys';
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
const notCounted = (page: Page): Locator => page.getByRole('switch', { name: 'Do not count this browser', exact: true });

/** What stands under the switch's label while the choice can be made. */
const REACH = 'It holds for this browser only, and works from the next page you open.';
/** And where a setting of the browser has settled it. */
const BROWSER_ASKS = 'Your browser already sends Global Privacy Control or Do Not Track, so nothing is counted.';

/** The privacy page, once the switch has been told how this browser stands. */
async function openPrivacy(page: Page): Promise<void> {
  await page.goto('/privacy/', { waitUntil: 'networkidle' });
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
}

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
    await expect(page.locator('main')).not.toContainText('Web Analytics');
    // Whose server answers is said either way.
    await expect(page.locator('main')).toContainText('belongs to Vercel');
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
      const address = path === '/no-such-page/' ? '/404/' : path;
      expect(server.notes.at(-1)).toEqual({ o: `${server.origin}${address}`, sv: '0.0.0', r: '' });
    }
    // The browser may keep the script from one page to the next, and never asks for anything else of the kind.
    expect(new Set(forCounting(server))).toEqual(new Set([`GET ${COUNTER_SCRIPT}`, `POST ${COUNTER_NOTES}`]));
  });

  counted('leaves out what follows the address of a page, and what was typed for a page that does not exist', async ({ page, server }) => {
    await page.goto('/privacy/?for=someone@example.com#saved', { waitUntil: 'networkidle' });
    await expect.poll(() => server.notes).toEqual([expect.objectContaining({ o: `${server.origin}/privacy/` })]);
    await page.goto('/someone@example.com', { waitUntil: 'networkidle' });
    await expect.poll(() => server.notes.length).toBe(2);
    expect(server.notes[1]).toEqual(expect.objectContaining({ o: `${server.origin}/404/` }));
  });

  counted('sends nothing more, whatever happens on the page after that', async ({ page, server }) => {
    await page.goto('/xer-viewer/', { waitUntil: 'networkidle' });
    await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
    await expect.poll(() => server.notes.length).toBe(1);
    await page.getByRole('button', { name: /^Try (a )?sample/ }).click();
    await expect(page.locator('.workspace')).toBeVisible();
    const before = server.asked.length;

    const tried = (): Promise<number> => page.evaluate(() => (window as Window & { tried?: number }).tried ?? 0);
    expect(await tried()).toBe(1);
    const happenings: [string, () => Promise<void>][] = [
      ['a link inside the page', () => page.locator('.skip-link').press('Enter')],
      ['Back', () => page.evaluate(() => history.back())],
      ['a change after "#"', () => page.evaluate(() => void (location.hash = 'tool'))],
      ['a new address without a new page', () => page.evaluate(() => history.pushState({}, '', '/elsewhere/'))],
      ['a hidden tab', () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))],
    ];
    for (const [what, happen] of happenings) {
      const times = await tried();
      await happen();
      // The script has wanted to send another note, and was not let.
      await expect.poll(tried, what).toBeGreaterThan(times);
    }
    await page.waitForTimeout(500);
    await page.goto('about:blank');
    await page.waitForTimeout(500);
    expect(server.asked.slice(before)).toEqual([]);
    expect(server.notes).toHaveLength(1);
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

      // The switch says that it is so already: on, not to be changed, and nothing kept of the visitor's own.
      await openPrivacy(page);
      await expect(notCounted(page)).toBeChecked();
      await expect(notCounted(page)).toBeDisabled();
      await expect(notCounted(page)).toHaveAccessibleDescription(BROWSER_ASKS);
      expect((await keptData(page)).local).not.toContain(NOT_COUNTED_KEY);
    });
  }

  counted('has a switch that keeps this browser out of the count from the next page on, and puts it back', async ({ page, server }) => {
    await openPrivacy(page);
    // The page that is open was counted as it opened.
    await expect.poll(() => server.notes.length).toBe(1);
    await expect(notCounted(page)).not.toBeChecked();
    await expect(notCounted(page)).toBeEnabled();
    await notCounted(page).check();
    expect(await keptData(page)).toEqual(only([NOT_COUNTED_KEY]));

    const before = server.asked.length;
    for (const path of ['/', '/batch-replace/', '/privacy/']) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(scripts(page)).toHaveCount(0);
      expect(await page.evaluate(() => 'vaq' in window || 'va' in window)).toBe(false);
    }
    expect(server.asked.slice(before).filter((request) => request.includes('_vercel'))).toEqual([]);
    expect(server.notes).toHaveLength(1);

    await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
    await expect(notCounted(page)).toBeChecked();
    await notCounted(page).uncheck();
    // The choice is gone. Batch Replace, which was opened on the way, keeps a list of its own.
    expect((await keptData(page)).local).not.toContain(NOT_COUNTED_KEY);
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect(scripts(page)).toHaveCount(1);
    await expect.poll(() => server.notes.length).toBe(2);
  });

  counted('forgets the choice when all that the browser keeps is removed', async ({ page, server }) => {
    await openPrivacy(page);
    const row = page.locator('.saved-list li').filter({ hasText: 'Your choice not to be counted' });
    await expect(row.getByText('Not saved', { exact: true })).toBeVisible();
    // The list follows the switch over it, and the switch follows the list.
    await notCounted(page).check();
    await expect(row.getByText('Saved', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Remove all of it' }).click();
    await expect(page.locator('.saved-foot')).toContainText('your choice not to be counted');
    await page.locator('.saved-foot').getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(notCounted(page)).not.toBeChecked();
    await expect(row.getByText('Not saved', { exact: true })).toBeVisible();
    expect(await keptData(page)).toEqual(only([]));
    await page.goto('/', { waitUntil: 'networkidle' });
    await expect.poll(() => server.notes.length).toBe(2);
  });

  counted('follows the choice made in another tab', async ({ page, context }) => {
    await openPrivacy(page);
    const other = await context.newPage();
    await openPrivacy(other);
    await notCounted(other).check();
    await expect(notCounted(page)).toBeChecked();
    await notCounted(other).uncheck();
    await expect(notCounted(page)).not.toBeChecked();
  });

  counted('is switched with the keys, and says what it is and whether it is on', async ({ page }) => {
    await openPrivacy(page);
    await expect(notCounted(page)).toHaveAccessibleName('Do not count this browser');
    expect(await notCounted(page).getAttribute('type')).toBe('checkbox');
    await expect(notCounted(page)).toHaveAccessibleDescription(new RegExp(`^${REACH}`));
    await tabTo(page, notCounted(page));
    expect((await stopNow(page))?.wrong).toEqual([]);
    await page.keyboard.press('Space');
    await expect(notCounted(page)).toBeChecked();
    await expect(notCounted(page)).toBeFocused();
    await page.keyboard.press('Space');
    await expect(notCounted(page)).not.toBeChecked();
    // And it is left as any other control is.
    await pressTab(page);
    await expect(notCounted(page)).not.toBeFocused();
  });

  counted('says so where the browser keeps no site data, and keeps the switch from being pressed', async ({ page, server }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get: () => {
          throw new DOMException('The operation is insecure.', 'SecurityError');
        },
      });
    });
    await openPrivacy(page);
    await expect(notCounted(page)).toBeDisabled();
    await expect(notCounted(page)).not.toBeChecked();
    await expect(notCounted(page)).toHaveAccessibleDescription(
      'This browser keeps no site data, so it cannot keep this choice. Global Privacy Control, Do Not Track or a content blocker still keep it out of the count.',
    );
    // Nothing has been chosen, so the page is counted as for anyone.
    await expect.poll(() => server.notes.length).toBe(1);
  });

  for (const width of [1440, 320]) {
    counted(`keeps the switch and its words in the window ${width}px wide, and breaks no rule`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await openPrivacy(page);
      const look = async (state: string): Promise<void> => {
        const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(over, state).toBe(0);
        expect(await brokenRules(page), state).toEqual([]);
      };
      await look('off');
      await notCounted(page).check();
      await look('on');
    });
  }

  counted('says on the privacy page how it counts', async ({ page }) => {
    await page.goto('/privacy/');
    await expect(explanation(page)).toBeVisible();
    await expect(page.locator('main')).toContainText('switch on “Do not count this browser” below');
    await expect(page.locator('main')).toContainText('switch on Global Privacy Control or Do Not Track in your browser');
  });

  counted.describe('with scripts off', () => {
    counted.use({ javaScriptEnabled: false });

    counted('shows no switch that would do nothing, and says why', async ({ page, server }) => {
      await page.goto('/privacy/');
      await expect(explanation(page)).toBeVisible();
      await expect(notCounted(page)).toHaveCount(0);
      // A search by text passes over whatever is there for want of scripts.
      const said = page.locator('main noscript p');
      await expect(said).toBeVisible();
      expect(await said.innerText()).toBe('Scripts are switched off in your browser, so no page view is counted and there is nothing to switch off.');
      expect(server.notes).toEqual([]);
    });
  });
});
