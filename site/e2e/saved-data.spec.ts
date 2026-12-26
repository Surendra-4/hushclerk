import type { Locator, Page } from '@playwright/test';
import { toolPages } from '../src/config/tools';
import { kept } from '../src/content/kept';
import { currencyWords } from '../src/content/pricing';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

/**
 * What the site keeps in the visitor's browser: no cookie, nothing that the privacy page does not list, and
 * nothing that its button leaves behind.
 */

/** Has the host name the country, as Vercel does: the server of these tests cannot. */
async function nameCountry(page: Page, country = 'DE'): Promise<void> {
  await page.route('**/country.txt', (route) => route.fulfill({ headers: { 'X-Country': country } }));
}

/** Loads a page and waits until its islands have taken over from the page as the server drew it. */
async function open(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0);
}

/** Everything the browser holds for the site, wherever a page could have put it. */
async function held(page: Page): Promise<Record<string, unknown>> {
  const inPage = await page.evaluate(async () => ({
    cookie: document.cookie,
    local: Object.keys(localStorage).toSorted(),
    session: Object.keys(sessionStorage),
    // One of the three engines cannot list its databases when it runs like this.
    databases: ((await indexedDB.databases?.()) ?? []).map(({ name }) => name),
    caches: await caches.keys(),
    workers: (await navigator.serviceWorker.getRegistrations()).length,
  }));
  return { ...inPage, cookies: await page.context().cookies() };
}

const holding = (local: readonly string[]): Record<string, unknown> => ({
  cookie: '',
  cookies: [],
  local: local.toSorted(),
  session: [],
  databases: [],
  caches: [],
  workers: 0,
});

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
}

/** The part of the privacy page under the list, and what is in it. */
const foot = (page: Page): Locator => page.getByRole('group', { name: 'What is saved in this browser' });
const remove = (page: Page): Locator => foot(page).getByRole('button', { name: 'Remove all of it' });
const row = (page: Page, name: string): Locator => page.locator('.saved-list li').filter({ hasText: new RegExp(name, 'i') });

test('no page and no tool keeps anything that the privacy page does not list, and none sets a cookie', async ({ page }) => {
  await nameCountry(page);
  const known = kept.map(({ key }) => key);
  const strange: string[] = [];
  const check = async (after: string): Promise<void> => {
    const { local, ...elsewhere } = await held(page);
    const { local: _none, ...nothing } = holding([]);
    expect(elsewhere, after).toEqual(nothing);
    strange.push(...(local as string[]).filter((name) => !known.includes(name)).map((name) => `${name}, after ${after}`));
  };

  for (const { path } of toolPages) {
    await open(page, path);
    await page.getByRole('button', { name: /^Try (a )?sample/ }).click();
    await expect(page.locator('.workspace')).toBeVisible();
    await check(`the sample of ${path}`);
  }
  await chooseRupees(page);
  await check('a change of the currency');
  await enterKey(page, await mintTestLicence(['all']));
  await check('a licence key');
  // With a key the paid part is open, where a tool might keep something more.
  for (const { path } of toolPages) {
    await open(page, path);
    await page.getByRole('button', { name: /^Try (a )?sample/ }).click();
    await expect(page.locator('.workspace')).toBeVisible();
    await check(`the sample of ${path}, with a key`);
  }

  expect(strange).toEqual([]);
  // And the list names nothing that the site no longer keeps.
  expect(await held(page)).toEqual(holding(known));
});

test('the privacy page lists it all, says which of it is saved right now, and never shows the key', async ({ page }) => {
  await open(page, '/privacy/');
  await expect(page.getByRole('heading', { name: 'What this site keeps in your browser', level: 2 })).toBeVisible();
  await expect(page.locator('.saved-list li')).toHaveCount(kept.length);
  for (const { why } of kept) await expect(page.getByText(why, { exact: true })).toBeVisible();
  await expect(page.locator('.saved-list').getByText('Not saved', { exact: true })).toHaveCount(kept.length);
  await expect(foot(page)).toHaveText('Nothing is saved in this browser now.');

  // The answer about the country comes after the page has been drawn.
  await nameCountry(page);
  await open(page, '/privacy/');
  await expect(row(page, 'the country you are in').getByText('Saved', { exact: true })).toBeVisible();
  await expect(page.locator('.saved-list').getByText('Not saved', { exact: true })).toHaveCount(kept.length - 1);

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
  expect(await held(page)).toEqual(holding(kept.map(({ key }) => key)));
  await expect(page.locator('.saved-list').getByText('Saved', { exact: true })).toHaveCount(kept.length);
  await expect(headerButton(page, 'Licence active')).toBeVisible();

  // It asks first, says what goes with the key, and takes no for an answer.
  await remove(page).click();
  await expect(foot(page)).toBeFocused();
  await expect(foot(page).getByRole('status')).toContainText('Remove all of it from this browser?');
  for (const { name } of kept) await expect(foot(page).getByRole('status')).toContainText(name);
  await expect(foot(page)).toContainText('The paid part of the tools ends in this browser until you enter the licence key again.');
  await expect(foot(page)).toContainText('If Batch Replace is open in another tab');
  await foot(page).getByRole('button', { name: 'Keep', exact: true }).click();
  await expect(remove(page)).toBeFocused();
  expect(await held(page)).toEqual(holding(kept.map(({ key }) => key)));

  await remove(page).click();
  await foot(page).getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(foot(page)).toBeFocused();
  const outcome = foot(page).getByRole('status');
  await expect(outcome).toContainText('Nothing is saved in this browser now');
  await expect(outcome).toContainText('Removed: your licence key, your Batch Replace list and options, the currency you chose and the country you are in.');
  await expect(page.locator('.saved-list').getByText('Not saved', { exact: true })).toHaveCount(kept.length);
  await expect(headerButton(page, 'Licence key')).toBeVisible();
  expect(await held(page)).toEqual(holding([]));

  // The next pages know nothing of the last visit: the prices, the list and the key are as they were at first.
  await page.unroute('**/country.txt');
  await open(page, '/pricing/');
  await expect(page.getByRole('button', { name: currencyWords.USD.change, exact: true })).toBeVisible();
  expect(await held(page)).toEqual(holding([]));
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
  expect(await held(page)).toEqual(holding([]));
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

test('the list and the question fit the narrowest phone', async ({ page }) => {
  await saveEverything(page, await mintTestLicence(['all'], 'month'));
  await page.setViewportSize({ width: 320, height: 640 });
  const sideways = (): Promise<number> =>
    page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await open(page, '/privacy/');
  expect(await sideways()).toBe(0);
  await remove(page).click();
  await expect(foot(page).getByRole('button', { name: 'Remove', exact: true })).toBeVisible();
  expect(await sideways()).toBe(0);
});
