import type { Locator, Page } from '@playwright/test';
import { NOT_COUNTED_KEY } from '../src/config/not-counted';
import { kept } from '../src/content/kept';
import { currencyWords } from '../src/content/pricing';
import { keptData, only } from './helpers/kept-data';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

/**
 * The list on the privacy page of what the site keeps in the visitor's browser, and the button that removes
 * it. That nothing is kept that is not on the list is checked by `test` itself, for every test.
 */

/**
 * What a site that does not count its page views, as this one is built, offers to keep. The choice not to be
 * counted is listed there only while a browser still has it; page-views.spec.ts has the site that counts.
 */
const offered = kept.filter(({ key }) => key !== NOT_COUNTED_KEY);

/** Has the host name the country, as Vercel does: the server of these tests cannot. */
async function nameCountry(page: Page, country = 'DE'): Promise<void> {
  await page.route('**/country.txt', (route) => route.fulfill({ headers: { 'X-Country': country } }));
}

/** Loads a page and waits until its islands have taken over from the page as the server drew it. */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
}

const find = (page: Page): Locator => page.getByLabel('Find', { exact: true });
const headerButton = (page: Page, name: 'Licence key' | 'Licence active'): Locator =>
  page.getByRole('banner').getByRole('button', { name, exact: true });

async function chooseRupees(page: Page): Promise<void> {
  await open(page, '/pricing/');
  await page.getByRole('button', { name: currencyWords.USD.change, exact: true }).click();
}

async function enterKey(page: Page, key: string): Promise<void> {
  await headerButton(page, 'Licence key').click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox').fill(key);
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
}

/** Puts something in every place there is, with the tools themselves. */
async function saveEverything(page: Page, key: string): Promise<void> {
  await nameCountry(page);
  await chooseRupees(page);
  await enterKey(page, key);
  await open(page, '/batch-replace/');
  await page.getByRole('button', { name: /^Try (a )?sample/ }).click();
  await find(page).nth(2).fill('Old Street 1');
  // Left from a time when the site counted: a site that no longer does still lists it and removes it.
  await page.evaluate((key) => localStorage.setItem(key, '1'), NOT_COUNTED_KEY);
}

/** The part of the privacy page under the list, and what is in it. */
const foot = (page: Page): Locator => page.locator('.saved-foot > div');
const remove = (page: Page): Locator => foot(page).getByRole('button', { name: 'Remove all of it' });
const row = (page: Page, name: string): Locator => page.locator('.saved-list li').filter({ hasText: new RegExp(name, 'i') });

for (const [what, keep] of [
  ['something that the list does not name', () => localStorage.setItem('odt.unlisted', '1')],
  ['a cookie', () => void (document.cookie = 'seen=1')],
] as const) {
  test.fail(`a page that keeps ${what} fails its test`, async ({ page }) => {
    await page.goto('/');
    await page.evaluate(keep);
  });
}

test('the privacy page lists it all, says which of it is saved right now, and never shows the key', async ({ page }) => {
  await open(page, '/privacy/');
  await expect(page.getByRole('heading', { name: 'What this site keeps in your browser', level: 2 })).toBeVisible();
  await expect(page.locator('.saved-list li')).toHaveCount(offered.length);
  for (const { why } of offered) await expect(page.getByText(why, { exact: true })).toBeVisible();
  await expect(page.locator('.saved-list').getByText('Not saved', { exact: true })).toHaveCount(offered.length);
  await expect(foot(page)).toHaveText('Nothing is saved in this browser now.');

  // The answer about the country comes after the page has been drawn.
  await nameCountry(page);
  await open(page, '/privacy/');
  await expect(row(page, 'the country you are in').getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.locator('.saved-list').getByText('Not saved', { exact: true })).toHaveCount(offered.length - 1);

  // A key entered on this page, and one entered in another tab.
  const key = await mintTestLicence(['all'], 'month');
  await enterKey(page, key);
  await expect(row(page, 'your licence key').getByText('Saved', { exact: true })).toBeVisible();
  expect(await page.locator('html').innerHTML()).not.toContain(key.slice(0, 40));
  const other = await page.context().newPage();
  await nameCountry(other);
  await chooseRupees(other);
  await expect(row(page, 'the currency you chose').getByText('Saved', { exact: true })).toBeVisible();
});

test('one press and one answer remove it all, and the tools start as on a first visit', async ({ page }) => {
  await saveEverything(page, await mintTestLicence(['all'], 'month'));
  await open(page, '/privacy/');
  expect(await keptData(page)).toEqual(only(kept.map(({ key }) => key)));
  await expect(page.locator('.saved-list').getByText('Saved', { exact: true })).toHaveCount(kept.length);
  await expect(headerButton(page, 'Licence active')).toBeVisible();

  // It asks first, says what goes with the key, and takes no for an answer.
  await remove(page).click();
  await expect(foot(page)).toBeFocused();
  await expect(foot(page)).toHaveRole('group');
  await expect(foot(page)).toHaveAccessibleName('Remove all of it from this browser?');
  for (const { name } of kept) await expect(foot(page).getByRole('status')).toContainText(name);
  await expect(foot(page)).toContainText('The paid part of the tools is closed in this browser until you enter the licence key again. You will need the message it came in.');
  await expect(foot(page)).toContainText('If Batch Replace is open in another tab');
  await foot(page).getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(remove(page)).toBeFocused();
  expect(await keptData(page)).toEqual(only(kept.map(({ key }) => key)));

  await remove(page).click();
  await foot(page).getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(foot(page)).toBeFocused();
  await expect(foot(page)).toHaveAccessibleName('Nothing is saved in this browser now');
  const outcome = foot(page).getByRole('status');
  await expect(outcome).toContainText('Removed: your licence key, your Batch Replace list and options, the currency you chose, the country you are in and your choice not to be counted.');
  await expect(page.locator('.saved-list').getByText('Not saved', { exact: true })).toHaveCount(kept.length);
  await expect(headerButton(page, 'Licence key')).toBeVisible();
  expect(await keptData(page)).toEqual(only([]));

  // The next pages know nothing of the last visit: the prices, the list and the key are as they were at first.
  await page.unroute('**/country.txt');
  await open(page, '/pricing/');
  await expect(page.getByRole('button', { name: currencyWords.USD.change, exact: true })).toBeVisible();
  expect(await keptData(page)).toEqual(only([]));
  await open(page, '/batch-replace/');
  await expect(headerButton(page, 'Licence key')).toBeVisible();
  await page.getByRole('button', { name: /^Try (a )?sample/ }).click();
  await expect(find(page)).toHaveCount(3);
  await expect(find(page).nth(0)).toHaveValue('Acme Pvt Ltd');
  await expect(find(page).nth(2)).toHaveValue('');
});

test('it is all done with the keyboard', async ({ page }) => {
  await nameCountry(page);
  await open(page, '/privacy/');
  await expect(row(page, 'the country you are in').getByText('Saved', { exact: true })).toBeVisible();
  await remove(page).focus();
  await page.keyboard.press('Enter');
  await expect(foot(page)).toBeFocused();
  // Without a key and without a list of changes there is nothing to say about either.
  await expect(foot(page)).not.toContainText('paid part');
  await expect(foot(page)).not.toContainText('another tab');
  // Safari's engine leaves buttons out of the way of the Tab key unless its user asks for them.
  await foot(page).getByRole('button', { name: 'Remove', exact: true }).focus();
  await page.keyboard.press('Space');
  await expect(foot(page)).toBeFocused();
  await expect(foot(page).getByRole('status')).toContainText('Removed: the country you are in.');
  expect(await keptData(page)).toEqual(only([]));
});

test('a key whose plan has ended is removed without a word about the paid part', async ({ page }) => {
  const day = 86_400_000;
  const old = await mintTestLicence(['all'], 'week', new Date(Date.now() - 30 * day));
  await page.addInitScript((key) => {
    localStorage.setItem('odt.license', key);
  }, old);
  await open(page, '/privacy/');
  await expect(row(page, 'your licence key').getByText('Saved', { exact: true })).toBeVisible();
  await remove(page).click();
  await expect(foot(page)).toContainText('This removes your licence key.');
  await expect(foot(page)).not.toContainText('paid part');
});

test('a browser that keeps no site data is told that nothing is saved', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get: () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
  });
  await open(page, '/privacy/');
  await expect(foot(page)).toHaveText('Nothing is saved in this browser now.');
});

test('it is right again when the visitor comes back to it, and when another tab has emptied it', async ({ page }) => {
  await nameCountry(page);
  await open(page, '/privacy/');
  await remove(page).click();
  await foot(page).getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(foot(page)).toHaveAccessibleName('Nothing is saved in this browser now');

  // Batch Replace has been opened from here, and Back has brought this page out of the browser's memory as it was.
  await page.evaluate(() => {
    localStorage.setItem('odt.replace.settings', '{}');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect(row(page, 'your Batch Replace list').getByText('Saved', { exact: true })).toBeVisible();
  await expect(foot(page)).toHaveText('Remove all of it');

  await remove(page).click();
  await expect(foot(page)).toHaveAccessibleName('Remove all of it from this browser?');
  const other = await page.context().newPage();
  await other.goto('/privacy/');
  await other.evaluate(() => localStorage.clear());
  await expect(foot(page)).toHaveText('Nothing is saved in this browser now.');
  // And what is saved after that is not met by a question that nobody has asked again.
  await other.evaluate(() => localStorage.setItem('odt.replace.settings', '{}'));
  await expect(foot(page)).toHaveText('Remove all of it');
});

for (const width of [390, 320]) {
  test.describe(`on a phone ${width}px wide`, () => {
    test.use({ hasTouch: true });

    test('the question fits, its answers are for a finger, and the list stays where it is', async ({ page }) => {
      // Saved in a wide window, where the button of the currency has its whole name.
      await saveEverything(page, await mintTestLicence(['all'], 'month'));
      await page.setViewportSize({ width, height: 640 });
      await open(page, '/privacy/');
      const sideways = (): Promise<number> =>
        page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      /** Where each line of the list stands under the first, and how tall its heading is, in whole pixels: Firefox computes a place anew a hair's breadth off. */
      const lines = (): Promise<number[][]> =>
        page.locator('.saved-list').evaluate((list) => {
          const top = list.getBoundingClientRect().top;
          return [...list.querySelectorAll('h3')].map((name) => [Math.round(name.getBoundingClientRect().top - top), name.offsetHeight]);
        });
      expect(await sideways()).toBe(0);
      const before = await lines();

      await remove(page).click();
      const yes = foot(page).getByRole('button', { name: 'Remove', exact: true });
      const no = foot(page).getByRole('button', { name: 'Keep', exact: true });
      await expect(foot(page)).toBeInViewport({ ratio: 1 });
      expect(await sideways()).toBe(0);
      const [first, second] = [await yes.boundingBox(), await no.boundingBox()];
      if (first === null || second === null) throw new Error('The answers are not drawn');
      expect(Math.round(second.y - first.y)).toBe(0);
      // Not every engine takes a browser with a touch screen for one that is worked with a finger.
      if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
        expect(Math.round(Math.min(first.height, second.height))).toBeGreaterThanOrEqual(44);
        expect(Math.round(second.x - first.x - first.width)).toBeGreaterThanOrEqual(12);
      }

      await yes.click();
      await expect(foot(page)).toHaveAccessibleName('Nothing is saved in this browser now');
      await expect(foot(page)).toBeInViewport({ ratio: 1 });
      expect(await lines()).toEqual(before);
      expect(await sideways()).toBe(0);
    });
  });
}
