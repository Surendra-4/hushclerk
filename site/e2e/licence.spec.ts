import { generateKeyPair, mintLicenseKey } from '@odt/license/mint';
import type { Locator, Page } from '@playwright/test';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

const DAY = 86_400_000;

/** Where the site keeps the visitor's key. */
const storedKey = (page: Page): Promise<string | null> => page.evaluate(() => localStorage.getItem('odt.license'));

const headerButton = (page: Page, name: 'Licence key' | 'Licence active'): Locator =>
  page.getByRole('banner').getByRole('button', { name, exact: true });

async function openDialog(page: Page): Promise<Locator> {
  await headerButton(page, 'Licence key').click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await expect(dialog).toBeVisible();
  return dialog;
}

/** Pastes `key` into the form inside `form` and asks for it to be used. */
async function useKey(form: Locator, key: string): Promise<void> {
  await form.getByRole('textbox').fill(key);
  await form.getByRole('button', { name: 'Use this key' }).click();
}

// A licence is checked in the browser. Nothing in the flow may fail quietly in the console, and
// that no request leaves the origin is checked by `test` itself.
let problems: string[];
test.beforeEach(({ page }) => {
  problems = [];
  page.on('console', (message) => {
    if (message.type() === 'error') problems.push(message.text());
  });
  page.on('pageerror', (error) => problems.push(error.message));
});
test.afterEach(() => {
  expect(problems).toEqual([]);
});

test('without a key the dialog waits for one', async ({ page }) => {
  await page.goto('/');
  const dialog = await openDialog(page);

  await expect(dialog.getByRole('textbox', { name: 'Licence key' })).toBeFocused();
  await expect(dialog.getByRole('button', { name: 'Use this key' })).toBeDisabled();
  await expect(dialog.getByText('Licence active')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(headerButton(page, 'Licence key')).toBeFocused();
});

test('a key that is damaged, foreign or out of date is turned down in plain words', async ({ page }) => {
  await page.goto('/');
  const dialog = await openDialog(page);
  const field = dialog.getByRole('textbox');
  const refusal = dialog.getByRole('alert');

  await useKey(dialog, 'ODT1.this-is-not-a-key');
  await expect(refusal).toContainText('This is not a whole licence key.');
  await expect(field).toHaveAttribute('aria-invalid', 'true');

  const stranger = await generateKeyPair();
  const foreign = await mintLicenseKey(stranger.privateKey, {
    id: 'ELSEWHERE',
    products: ['replace'],
    plan: 'lifetime',
    issuedAt: Math.floor(Date.now() / 1000),
    expiresAt: null,
  });
  await useKey(dialog, foreign);
  await expect(refusal).toContainText('This key was not issued for this site');

  await useKey(dialog, await mintTestLicence(['all'], 'week', new Date(Date.now() - 30 * DAY)));
  await expect(refusal).toContainText(
    /This key has run out: the 7-day pass for every tool expired at \d\d:\d\d on \d{1,2} \w+ \d{4}\./,
  );

  await expect(dialog.getByText('Licence active')).toHaveCount(0);
  expect(await storedKey(page)).toBeNull();
});

test('a good key is accepted at once, says what it unlocks, and is remembered', async ({ page }) => {
  const key = await mintTestLicence(['all'], 'month');
  const active = /^Your one-month plan for every tool is active until \d\d:\d\d on \d{1,2} \w+ \d{4}\.$/;
  await page.goto('/');
  const dialog = await openDialog(page);

  // As a mail program hands it over: wrapped, with a space at the end.
  await useKey(dialog, `${key.slice(0, 60)}\n${key.slice(60)} `);

  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await expect(dialog.getByText(active)).toBeVisible();
  await expect(dialog.getByRole('textbox')).toHaveValue('');
  expect(await storedKey(page)).not.toBeNull();

  await page.keyboard.press('Escape');
  await expect(headerButton(page, 'Licence active')).toBeFocused();

  await page.reload();
  await expect(headerButton(page, 'Licence active')).toBeVisible();

  await page.goto('/pricing/');
  await expect(page.locator('#licence').getByText(active)).toBeVisible();
});

test('a pass says until when it runs, and a key that has run out does not replace it', async ({ page }) => {
  await page.goto('/');
  const dialog = await openDialog(page);

  await useKey(dialog, await mintTestLicence(['all'], 'week'));
  const active = dialog.getByText(/Your 7-day pass for every tool is active until \d\d:\d\d on \d{1,2} \w+ \d{4}\./);
  await expect(active).toBeVisible();

  await useKey(dialog, await mintTestLicence(['all'], 'year', new Date(Date.now() - 400 * DAY)));
  await expect(dialog.getByRole('alert')).toContainText('This key has run out: the one-year plan for every tool');
  await expect(active).toBeVisible();
});

test('a page that Back brings out of the browser\'s memory knows the key entered since, and the key removed', async ({ page }) => {
  await page.goto('/pricing/');
  const panel = page.locator('#licence');
  await expect(headerButton(page, 'Licence key')).toBeVisible();

  // The key was entered on a page opened from this one, which then heard nothing of it. Back shows the page as it was left.
  const key = await mintTestLicence(['all'], 'year');
  await page.evaluate((entered) => {
    localStorage.setItem('odt.license', entered);
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  }, key);
  await expect(headerButton(page, 'Licence active')).toBeVisible();
  await expect(panel.getByText(/Your one-year plan for every tool is active until/)).toBeVisible();

  await page.evaluate(() => {
    localStorage.removeItem('odt.license');
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await expect(headerButton(page, 'Licence key')).toBeVisible();
  await expect(panel.getByText('Licence active')).toHaveCount(0);
});

test('a key entered on the pricing page unlocks the whole site, and can be removed there', async ({ page }) => {
  await page.goto('/pricing/');
  const panel = page.locator('#licence');
  await expect(headerButton(page, 'Licence key')).toBeVisible();

  // A key of the kinds that are not on sale: for some of the tools, and with no end.
  await useKey(panel, await mintTestLicence(['mail', 'xer']));
  await expect(
    panel.getByText('Your lifetime licence for Mailbox Converter and Schedule Viewer is active. It has no end date.'),
  ).toBeVisible();
  await expect(headerButton(page, 'Licence active')).toBeVisible();

  await panel.getByRole('button', { name: 'Remove this key' }).click();
  await expect(panel.getByText('The key was removed from this browser.')).toBeVisible();
  await expect(panel.getByText('Licence active')).toHaveCount(0);
  await expect(headerButton(page, 'Licence key')).toBeVisible();
  expect(await storedKey(page)).toBeNull();

  await page.reload();
  await expect(headerButton(page, 'Licence key')).toBeVisible();
  await expect(panel.getByRole('textbox', { name: 'Licence key' })).toBeVisible();
});
