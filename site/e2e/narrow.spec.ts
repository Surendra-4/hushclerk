import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { routes } from '../src/config/routes';
import { sampleMbox } from './fixtures/mail/sample-mail';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

const fixture = (path: string): string => fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url));

/** How far the page itself scrolls sideways, in pixels. What scrolls in a box of its own does not count. */
const sideways = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('on the narrowest phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  // An active licence makes the header as wide as it gets.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all']));
  });

  test('no page scrolls sideways', async ({ page }) => {
    const wide: Record<string, number> = {};
    for (const path of [...routes, '/no-such-page/']) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.getByRole('button', { name: 'Licence active' })).toBeVisible();
      const over = await sideways(page);
      if (over > 0) wide[path] = over;
    }
    expect(wide).toEqual({});
  });

  for (const [path, file, shown] of [
    ['/batch-replace/', fixture('replace/Company files/Letters/Offer letter.docx'), '1 file'],
    ['/access-to-excel/', fixture('access/every-type.accdb'), 'every-type.accdb'],
    ['/mbox-viewer/', { name: 'Mail.mbox', mimeType: 'application/mbox', buffer: Buffer.from(sampleMbox()) }, 'Mail.mbox'],
    ['/xer-viewer/', fixture('xer/synthetic.xer'), 'Critical path'],
    ['/payslip-splitter/', fixture('payslip/payroll.pdf'), 'Split by employee'],
  ] as const) {
    test(`${path} with a file open starts at the top of the window and does not scroll sideways`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: /^Choose (a file|files)$/ }).click();
      await (await chooser).setFiles(file);
      await expect(page.getByRole('heading', { name: shown, exact: true })).toBeVisible();
      // The file's name shows while it is still being read, so this waits for the tool to take the page.
      const stage = page.locator('.tool-stage');
      await expect.poll(() => stage.evaluate((box) => Math.round(box.getBoundingClientRect().top))).toBe(16);
      expect(await sideways(page)).toBe(0);
    });
  }
});

test.describe('on the narrowest phone, without a licence', () => {
  // The longest amount is one in rupees.
  test.use({ viewport: { width: 320, height: 640 }, timezoneId: 'Asia/Kolkata' });

  test('the plans, a price box and an unlock panel fit', async ({ page }) => {
    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    expect(await sideways(page)).toBe(0);

    await page.goto('/xer-viewer/', { waitUntil: 'networkidle' });
    expect(await sideways(page)).toBe(0);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose a file' }).click();
    await (await chooser).setFiles(fixture('xer/synthetic.xer'));
    await page.getByRole('switch', { name: 'Mark critical activities' }).click();
    const panel = page.locator('.unlock');
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
    expect(await sideways(page)).toBe(0);
  });
});

test('no step, statement or link is left alone on a line under a fuller one', async ({ page }) => {
  const alone: string[] = [];
  for (const path of [...routes, '/no-such-page/']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    for (const width of [1440, 1024, 900, 768, 700, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const lines = await page.locator('.steps, .plain-list, .link-list').evaluateAll((lists) =>
        lists.map((list) => {
          const perLine = new Map<number, number>();
          for (const item of list.children) {
            const top = Math.round(item.getBoundingClientRect().top);
            perLine.set(top, (perLine.get(top) ?? 0) + 1);
          }
          return { name: list.className, counts: [...perLine.values()] };
        }),
      );
      for (const { name, counts } of lines) {
        if (counts.includes(1) && Math.max(...counts) > 1) alone.push(`${path} at ${width}: ${name} ${counts.join(' + ')}`);
      }
    }
  }
  expect(alone).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Escape closes the menu of the header and shows that its button has the focus', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const button = page.getByRole('button', { name: 'Menu', exact: true });
    const menu = page.locator('#site-menu');

    await button.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
    await expect(page.locator('.site-menu-button:focus-visible')).toHaveCount(1);

    // From inside the menu as well. Safari's Tab key passes links by, so the focus is put on one.
    await button.click();
    await menu.getByRole('link').first().focus();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator('.site-menu-button:focus-visible')).toHaveCount(1);
  });
});
