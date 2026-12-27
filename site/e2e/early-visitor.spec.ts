import type { Page } from '@playwright/test';
import { TOOL_PATIENCE } from '../src/config/early-press';
import { BUTTON_NOT_ARRIVED, NO_SCRIPTS, NOT_ARRIVED, NOT_STARTED, TOOL_READY } from '../src/ui/problem';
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

const CAME = 'The tool has come';

/**
 * Has the page say when its tool has come, so that it need not be asked: a question of a test's counts as a press
 * of the visitor's there. To be called before the page is opened; `untilHere` waits.
 */
async function hearOfTool(page: Page): Promise<{ untilHere: () => Promise<void> }> {
  await page.addInitScript((words) => {
    document.addEventListener('astro:hydrate', ({ target }) => (target as Element).closest('main') && console.info(words), true);
  }, CAME);
  const said = page.waitForEvent('console', { predicate: (message) => message.text() === CAME, timeout: 0 });
  // A test that ends before the tool has come does not wait for it.
  said.catch(() => {});
  return { untilHere: async () => void (await said) };
}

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
    const { untilHere } = await hearOfTool(page);
    await page.goto('/batch-replace/', { waitUntil: 'commit' });
    await expect(chooseButton(page)).toBeVisible();
    await chooseButton(page).click();
    // Nothing is asked of the page until the tool is there: what a test asks counts as a press of the visitor's.
    await page.waitForTimeout(wait);
    release();
    await untilHere();
    await expect(busy(page)).toHaveCount(0);

    const asked = stage(page).getByText(TOOL_READY.message);
    await expect.poll(async () => dialogs() + (await asked.count())).toBe(1);
    if (wait < 4000) expect(dialogs()).toBe(1);
    if (wait > 6000) expect(dialogs()).toBe(0);
    if (dialogs() === 1) return;
    await expect(stage(page).getByRole('status').filter({ hasText: 'Press “Choose files”.' })).toHaveCount(1);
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

// What a test asks of a page counts as a press there, so between the old press and the tool only the mouse is moved.
for (const [what, act, stands] of [
  ['a right click', (page: Page) => page.mouse.click(60, 200, { button: 'right' }), false],
  ['a middle click', (page: Page) => page.mouse.click(60, 200, { button: 'middle' }), false],
  ['a mouse button that is held down', (page: Page) => page.mouse.move(60, 200).then(() => page.mouse.down()), false],
  // Whoever scrolls while they wait is still waiting.
  ['a turn of the wheel', (page: Page) => page.mouse.wheel(0, 600), true],
] as const) {
  test(`an old press on “Choose files” opens no dialog over ${what}`, async ({ page, host }) => {
    const dialogs = countDialogs(page);
    const release = host.hold(SCRIPTS);
    const { untilHere } = await hearOfTool(page);
    await page.goto('/batch-replace/', { waitUntil: 'commit' });
    await expect(chooseButton(page)).toBeVisible();
    await chooseButton(page).click();
    await page.waitForTimeout(6000);
    await act(page);
    await page.waitForTimeout(300);
    release();
    await untilHere();
    // A dialog would be asked for at once, and is heard of a little later.
    await page.waitForTimeout(1000);
    expect(dialogs()).toBe(0);
    await expect(busy(page)).toHaveCount(0);
    await expect(stage(page).getByText(TOOL_READY.message)).toHaveCount(stands ? 1 : 0);
  });
}

test('Shift, Control, Alt and Meta by themselves take no press back', async ({ page, host }) => {
  const release = host.hold(TOOL);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await trySample(page).click();
  for (const key of ['Shift', 'Control', 'Alt', 'Meta']) await page.keyboard.press(key);
  await expect(trySample(page)).toHaveAttribute('aria-busy', 'true');
  release();
  await expect(workspace(page)).toBeVisible();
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
  // An alert inside a place that is read out by itself would be read twice.
  await expect(page.locator('[role="status"] [role="alert"]')).toHaveCount(0);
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

test('a button outside a tool does not turn for ever either, and says what is wrong', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route(({ pathname }) => SCRIPTS.test(pathname), (route) => route.abort());
  await page.goto('/pricing/');
  const said = page.getByRole('alert');
  for (const button of [licenceButton(page), page.locator('#licence').getByRole('button', { name: 'Use this key' })]) {
    await expect.poll(async () => {
      // Forced, because a button that has nothing to check yet is marked as switched off. It can be pressed all the same.
      await button.click({ force: true });
      return busy(page).count();
    }).toBe(0);
    // Once, however often it is pressed, near the button, and without making the page wider.
    await expect(said).toHaveText([BUTTON_NOT_ARRIVED]);
    await expect(said).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0);
  }
  await page.keyboard.press('Escape');
  await expect(said).toHaveCount(0);
});

test('a button outside a tool that waits for half a minute says so, and works once its part has come', async ({ page, host }) => {
  await page.clock.install();
  const release = host.hold(SCRIPTS);
  await page.goto('/', { waitUntil: 'commit' });
  await licenceButton(page).click();
  await expect(licenceButton(page)).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.clock.fastForward(TOOL_PATIENCE);
  await expect(page.getByRole('alert')).toHaveText(BUTTON_NOT_ARRIVED);
  await expect(busy(page)).toHaveCount(0);
  // Pressed again, and then given up on by the browser as well: it is still said once.
  await licenceButton(page).click();
  await page.locator('header astro-island').evaluate((island) => island.dispatchEvent(new CustomEvent('astro:hydration-error', { bubbles: true })));
  await expect(page.locator('.not-arrived')).toHaveCount(1);
  release();
  await expect(page.getByRole('dialog', { name: 'Licence key' })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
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
