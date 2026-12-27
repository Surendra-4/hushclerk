import type { Page } from '@playwright/test';
import { TOOL_PATIENCE } from '../src/config/early-press';
import { NO_SCRIPTS, NOT_ARRIVED, NOT_STARTED, TOOL_READY } from '../src/ui/problem';
import { expect, test } from './helpers/host';
import { chooseButton, fixture, trySample, workspace } from './helpers/tool-page';

/**
 * The visitor who is quicker than the page: what becomes of a press and of a file while the tool is still on
 * its way, and what is said when it comes late or not at all. A network is not slowed down for this, but the
 * scripts are kept back, which every browser goes through.
 */

/** Every script of the site but the ones written into its pages. */
const SCRIPTS = /^\/_astro\/.*\.js$/;
/** The tool of a page alone. The licence button of the header has a script of its own, and comes. */
const TOOL = /^\/_astro\/(batch-replace|xer-viewer)\..*\.js$/;

const busy = (page: Page) => page.locator('[aria-busy="true"]');
const stage = (page: Page) => page.locator('.tool-stage');
const licenceButton = (page: Page) => page.getByRole('banner').getByRole('button', { name: 'Licence key' });
const here = (page: Page): Promise<void> => expect(page.locator('main astro-island[ssr]')).toHaveCount(0);

/**
 * Counts the file dialogs the page asks for from now on. Each test that waits for one calls this before it goes
 * to the page: the browser is told by it to hand the dialogs over, and one that comes sooner is never heard of.
 */
function countDialogs(page: Page): () => number {
  let dialogs = 0;
  page.on('filechooser', () => dialogs++);
  return () => dialogs;
}

test('a button that is pressed before the tool has come is pressed for the visitor when it has', async ({ page, host }) => {
  countDialogs(page);
  const release = host.hold(SCRIPTS);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await chooseButton(page).click();
  await expect(chooseButton(page)).toHaveAttribute('aria-busy', 'true');
  const chooser = page.waitForEvent('filechooser');
  release();
  await (await chooser).setFiles(fixture('replace/Company files/Letters/Offer letter.docx'));
  await expect(workspace(page)).toBeVisible();
});

// About five seconds after a press a browser opens no dialog for it any more. On neither side of that, nor at it, is a press lost.
for (const wait of [2500, 4600, 5200, 7000]) {
  test(`a press on “Choose files” ${wait / 1000} seconds before the tool comes opens the dialog or is asked for again`, async ({ page, host }) => {
    const release = host.hold(SCRIPTS);
    const dialogs = countDialogs(page);
    await page.goto('/batch-replace/', { waitUntil: 'commit' });
    await expect(chooseButton(page)).toBeVisible();
    await chooseButton(page).click();
    // Nothing is asked of the page until the tool is there: what a test asks counts as a press of the visitor's.
    await page.waitForTimeout(wait);
    release();
    await page.waitForTimeout(1500);
    await here(page);
    await expect(busy(page)).toHaveCount(0);

    const asked = stage(page).getByText(TOOL_READY.message);
    await expect.poll(async () => dialogs() + (await asked.count())).toBe(1);
    if (wait < 4000) expect(dialogs()).toBe(1);
    if (wait > 6000) expect(dialogs()).toBe(0);
    if (dialogs() === 1) return;
    await expect(stage(page).getByRole('status').first()).toContainText('Press “Choose files”.');
    await expect(chooseButton(page)).toBeFocused();
    await expect(chooseButton(page)).toBeInViewport({ ratio: 1 });
    expect(await chooseButton(page).evaluate((button) => button.matches(':focus-visible'))).toBe(true);
    const chooser = page.waitForEvent('filechooser');
    await page.evaluate(() => {});
    await page.keyboard.press('Enter');
    await chooser;
    await expect(asked).toHaveCount(0);
  });
}

test('what needs no dialog is done however late the tool comes', async ({ page, host }) => {
  const release = host.hold(SCRIPTS);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await trySample(page).click();
  await page.waitForTimeout(7000);
  release();
  await expect(workspace(page)).toBeVisible();

  const again = host.hold(SCRIPTS);
  await page.goto('/pricing/', { waitUntil: 'commit' });
  await licenceButton(page).click();
  await page.waitForTimeout(7000);
  again();
  await expect(page.getByRole('dialog', { name: 'Licence key' })).toBeVisible();
});

test('a press is taken back by whatever the visitor does next', async ({ page, host }) => {
  const dialogs = countDialogs(page);
  let release = host.hold(TOOL);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await expect(page.locator('header astro-island[ssr]')).toHaveCount(0);
  await chooseButton(page).click();
  await licenceButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox').pressSequentially('abc');
  await expect(busy(page)).toHaveCount(0);
  release();
  await here(page);
  await page.waitForTimeout(1000);
  expect(dialogs()).toBe(0);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await expect(dialog.getByRole('textbox')).toHaveValue('abc');
  await expect(stage(page).getByText(TOOL_READY.message)).toHaveCount(0);

  release = host.hold(TOOL);
  await page.goto('/xer-viewer/', { waitUntil: 'commit' });
  await trySample(page).click();
  await expect(trySample(page)).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Tab');
  await expect(busy(page)).toHaveCount(0);
  release();
  await here(page);
  await page.waitForTimeout(1000);
  await expect(trySample(page)).toBeVisible();
  await expect(workspace(page)).toHaveCount(0);
});

test('a second press on the same button counts from then', async ({ page, host }) => {
  const dialogs = countDialogs(page);
  const release = host.hold(SCRIPTS);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await chooseButton(page).click();
  await page.waitForTimeout(5000);
  await chooseButton(page).click();
  await expect(chooseButton(page)).toHaveAttribute('aria-busy', 'true');
  release();
  await expect.poll(dialogs).toBe(1);
});

test('a file that is dropped before the tool has come is not opened in place of the page', async ({ page, host }) => {
  const release = host.hold(SCRIPTS);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await expect(chooseButton(page)).toBeVisible();
  const refused = await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['a letter'], 'letter.docx'));
    return ['dragover', 'drop'].map((type) => !document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true })));
  });
  expect(refused).toEqual([true, true]);
  release();
});

/** The tool has given way to a notice, and nothing of it waits or can be pressed any more. */
async function expectGone(page: Page, words: RegExp): Promise<void> {
  await expect(stage(page).getByRole('alert')).toContainText(words);
  await expect(stage(page).locator('.notice')).toHaveCount(1);
  await expect(chooseButton(page)).toBeHidden();
  await expect(busy(page)).toHaveCount(0);
  await expect(page.locator('.spinner').filter({ visible: true })).toHaveCount(0);
}

test('a tool that the browser cannot fetch gives way to a notice', async ({ page }) => {
  await page.route(({ pathname }) => TOOL.test(pathname), (route) => route.abort());
  await page.goto('/xer-viewer/', { waitUntil: 'commit' });
  await expectGone(page, new RegExp(NOT_STARTED.message));
  await expect(stage(page).getByRole('alert')).toContainText(NOT_STARTED.advice);
});

test('a tool whose script breaks off halfway gives way to a notice, in time', async ({ page, host }) => {
  await page.clock.install();
  host.breakOff(TOOL);
  await page.goto('/xer-viewer/', { waitUntil: 'commit' });
  await chooseButton(page).click();
  // Safari's engine says nothing of this one, and is found out by the clock.
  await page.clock.fastForward(TOOL_PATIENCE);
  await expectGone(page, new RegExp(`${NOT_STARTED.message}|${NOT_ARRIVED.message}`));
});

test('a tool of which nothing is heard gives way to a notice, and takes its place back when it comes', async ({ page, host }) => {
  await page.clock.install();
  const release = host.hold(TOOL);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await trySample(page).click();
  await expect(trySample(page)).toHaveAttribute('aria-busy', 'true');
  await page.clock.fastForward(TOOL_PATIENCE - 5000);
  await expect(trySample(page)).toHaveAttribute('aria-busy', 'true');
  await page.clock.fastForward(5000);
  await expectGone(page, new RegExp(NOT_ARRIVED.message));
  await expect(stage(page).getByRole('alert')).toContainText(NOT_ARRIVED.advice);

  // The press still stands, since nothing else was done meanwhile.
  release();
  await expect(workspace(page)).toBeVisible();
  await expect(stage(page).getByRole('alert')).toHaveCount(0);
});

test('a button beside a tool does not turn for ever either', async ({ page }) => {
  await page.route(({ pathname }) => SCRIPTS.test(pathname), (route) => route.abort());
  await page.goto('/pricing/');
  await expect.poll(async () => {
    await licenceButton(page).click();
    return busy(page).count();
  }).toBe(0);
});

test.describe('without scripts', () => {
  test.use({ javaScriptEnabled: false });

  test('a tool says what it needs', async ({ page }) => {
    await page.goto('/access-to-excel/');
    // A search by text passes over whatever is there for want of scripts.
    const notice = page.locator('.tool-stage > noscript > .notice');
    await expect(notice).toBeVisible();
    expect(await notice.innerText()).toContain(NO_SCRIPTS.message);
    await expect(page.locator('.tool-stage .notice')).toHaveCount(1);
  });
});
