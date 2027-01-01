import type { Locator, Page } from '@playwright/test';
import { pressTab, tabTo } from './helpers/keys';
import { expect, test } from './helpers/test';
import { choose, chooseButton, fixture, holdSamples, madeUp, openTool, trySample, workspace } from './helpers/tool-page';

/**
 * A tool moves the focus to what it has read or made: the list of a mailbox, the first field of a job, a
 * password. That can come long after it was asked for. Whoever has meanwhile put the focus on something that
 * stays on the page keeps their place, and so does whoever has clicked on something that stays, until they move
 * the focus. Where the focus is nowhere by then, or on a button or a link that has gone with what stood there
 * before, what has come takes it otherwise, whatever keys were pressed.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const PHONE = { width: 390, height: 844 };
const GRID = '.mail-workspace [role="grid"]';
const FILTER = '.mail-list input[type="search"]';
/** The panel that says a file is being read, or a sample fetched. */
const READING = '.dropzone[aria-busy="true"]';

const skipLink = (page: Page): Locator => page.locator('.skip-link');
/** The link under the drop panel, which goes once a workspace is there. */
const howLink = (page: Page): Locator => page.getByRole('link', { name: /^How the tools work without an upload/ });

/**
 * Presses a key and puts the focus on `target` the moment `sign` is on the page, or presses the key and leaves
 * the focus where it is when there is no target. From inside the page: from outside a test is not that quick.
 */
async function moveWhen(page: Page, sign: string, target: string | null): Promise<void> {
  await page.evaluate(
    ({ sign, target }) => {
      const watch = new MutationObserver(() => {
        if (document.querySelector(sign) === null) return;
        watch.disconnect();
        dispatchEvent(new KeyboardEvent('keydown', { key: target === null ? 'Shift' : 'Tab' }));
        if (target !== null) document.querySelector<HTMLElement>(target)!.focus();
      });
      watch.observe(document, { subtree: true, childList: true, attributes: true });
    },
    { sign, target },
  );
}

/** Until whatever was on its way to the page, and what follows from it, has come. */
const settled = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 250))));

/** Where the focus is once all has come: 'on it' where `wanted` has it, and otherwise what does. */
async function focusAt(page: Page, wanted: Locator): Promise<string> {
  await settled(page);
  return wanted.evaluate((wanted) => {
    const at = document.activeElement;
    if (at === wanted) return 'on it';
    if (at === null || at === document.body) return 'nowhere';
    return `on ${at.tagName.toLowerCase()} “${(at.getAttribute('aria-label') ?? at.textContent ?? '').trim().slice(0, 40)}”`;
  });
}

for (const [device, viewport] of [
  ['a laptop', { width: 1280, height: 900 }],
  ['a phone', PHONE],
] as const) {
  test.describe(`in the window of ${device}`, () => {
    test.use({ viewport });

    for (const path of ['/olm-converter/', '/mbox-to-pdf/']) {
      test(`a mailbox that appears leaves the focus where it was put: ${path}`, async ({ page }) => {
        await openTool(page, path);
        await moveWhen(page, GRID, '.skip-link');
        await trySample(page).click();
        await expect(page.locator(GRID)).toBeVisible();
        expect(await focusAt(page, skipLink(page))).toBe('on it');
        // And the Tab key goes on from there, past the header.
        await pressTab(page);
        await expect(page.getByRole('link', { name: 'Hushclerk' }).first()).toBeFocused();
      });
    }
  });
}

test('typing into the filter of a mailbox that has just appeared goes on in the field', async ({ page }) => {
  await openTool(page, '/olm-converter/');
  await moveWhen(page, GRID, FILTER);
  await trySample(page).click();
  await expect(page.locator(GRID)).toBeVisible();
  expect(await focusAt(page, page.locator(FILTER))).toBe('on it');
  await page.keyboard.type('Price');
  await expect(page.locator(FILTER)).toHaveValue('Price');
});

interface Tool {
  tool: string;
  path: string;
  /** What the sample's coming puts on the page and gives the focus to. */
  comes: (page: Page) => Locator;
  /** Until the tool has its sample. */
  ready: (page: Page) => Promise<void>;
}

const TOOLS: readonly Tool[] = [
  {
    tool: 'Batch Replace',
    path: '/batch-replace/',
    comes: (page) => page.locator('[data-find-of]').first(),
    ready: (page) => expect(workspace(page)).toBeVisible(),
  },
  {
    tool: 'Access to Excel',
    path: '/access-to-excel/',
    comes: (page) => page.getByRole('listbox', { name: 'Tables' }),
    ready: (page) => expect(workspace(page)).toBeVisible(),
  },
  {
    tool: 'the Mailbox Converter',
    path: '/olm-converter/',
    comes: (page) => page.getByRole('grid', { name: 'Messages' }),
    ready: (page) => expect(workspace(page)).toBeVisible(),
  },
  {
    tool: 'the Schedule Viewer',
    path: '/xer-viewer/',
    comes: (page) => page.getByRole('treegrid', { name: 'Activities' }),
    ready: (page) => expect(workspace(page)).toBeVisible(),
  },
  {
    tool: 'PayslipSplit',
    path: '/payslip-splitter/',
    comes: (page) => page.locator('.workspace-bar h2'),
    ready: (page) => expect(page.getByRole('button', { name: 'Split and download' })).toBeEnabled(),
  },
];

// The sample is asked for with the keys, and is held back while one more key is pressed. The focus is then on
// "Cancel", which goes with its panel, and after Tab on the link under it, which goes with the opening panel.
for (const { tool, path, comes, ready } of TOOLS) {
  for (const [key, pressed] of [
    ['Shift', 'Shift pressed'],
    ['a', 'a letter typed'],
    ['Tab', 'Tab pressed onto a link that goes'],
  ] as const) {
    test(`${tool}: ${pressed} while the sample is on its way, and what appears takes the focus`, async ({ page }) => {
      const release = await holdSamples(page);
      await openTool(page, path);
      await tabTo(page, trySample(page));
      await page.keyboard.press('Enter');
      await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
      if (key === 'Tab') {
        await pressTab(page);
        await expect(howLink(page)).toBeFocused();
      } else {
        await page.keyboard.press(key);
      }
      await release();
      await ready(page);
      expect(await focusAt(page, comes(page))).toBe('on it');
    });
  }
}

test('a mailbox has the focus on its list where nothing was pressed or focused after it was asked for', async ({ page }) => {
  await openTool(page, '/olm-converter/');
  await trySample(page).click();
  await expect(page.locator(GRID)).toBeFocused();

  await openTool(page, '/olm-converter/');
  await trySample(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(GRID)).toBeFocused();
});

test('a pointer user who clicked the heading while a mailbox was on its way is left there', async ({ page }) => {
  const release = await holdSamples(page);
  await openTool(page, '/olm-converter/');
  await trySample(page).click();
  await expect(page.locator(READING)).toBeVisible();
  // A heading takes no focus: the click leaves it on the page as a whole, which is where it then stays.
  await page.getByRole('heading', { level: 1 }).click();
  await release();
  await expect(page.locator(GRID)).toBeVisible();
  expect(await focusAt(page, page.locator('body'))).toBe('on it');
});

/** Asks for the sample with the pointer, holds it back, and clicks the heading while it is on its way. */
async function clickHeadingWhileWaiting(page: Page, path: string): Promise<() => Promise<void>> {
  const release = await holdSamples(page);
  await openTool(page, path);
  await trySample(page).click();
  await expect(page.locator(READING)).toBeVisible();
  await page.getByRole('heading', { level: 1 }).click();
  return release;
}

// A click is where somebody is until they move the focus.
for (const { tool, path, comes, ready } of TOOLS) {
  test(`${tool}: the heading clicked, then Tab, while the sample is on its way, and what appears takes the focus`, async ({ page }) => {
    const release = await clickHeadingWhileWaiting(page, path);
    await pressTab(page);
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await release();
    await ready(page);
    expect(await focusAt(page, comes(page))).toBe('on it');
  });
}

test('the heading clicked, then the focus put on "Cancel" with no key, while a mailbox is on its way, and its list takes the focus', async ({ page }) => {
  const release = await clickHeadingWhileWaiting(page, '/olm-converter/');
  await page.getByRole('button', { name: 'Cancel' }).focus();
  await release();
  await expect(page.locator(GRID)).toBeVisible();
  expect(await focusAt(page, page.locator(GRID))).toBe('on it');
});

// A key that moves no focus leaves a reader where they clicked, and the next PageDown still goes to the page.
for (const { tool, path, comes, ready } of TOOLS) {
  for (const [key, pressed] of [
    ['PageDown', 'PageDown pressed'],
    ['Control', 'Ctrl pressed'],
  ] as const) {
    test(`${tool}: the heading clicked, then ${pressed}, while the sample is on its way, and the focus stays where it was`, async ({ page }) => {
      const release = await clickHeadingWhileWaiting(page, path);
      await page.keyboard.press(key);
      await release();
      await ready(page);
      expect(await focusAt(page, comes(page))).toBe('nowhere');
      await page.evaluate(() => scrollTo(0, 0));
      await page.keyboard.press('PageDown');
      await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
      expect(await focusAt(page, comes(page))).toBe('nowhere');
    });
  }
}

test('a click made as the opening panel is drawn still holds the focus back once the panel has put it on "Cancel"', async ({ page }) => {
  const release = await holdSamples(page);
  await openTool(page, '/olm-converter/');
  // Before the panel has had a frame to put the focus on its button. From inside the page: from outside a test is not that quick.
  await page.evaluate((reading) => {
    const watch = new MutationObserver(() => {
      if (document.querySelector(reading) === null) return;
      watch.disconnect();
      document.querySelector('h1')!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    });
    watch.observe(document, { subtree: true, childList: true, attributes: true });
  }, READING);
  await trySample(page).click();
  await expect(page.locator(READING)).toBeVisible();
  await release();
  await expect(page.locator(GRID)).toBeVisible();
  expect(await focusAt(page, page.locator(GRID))).toBe('nowhere');
});

test('a click on words that go with the opening panel does not hold the focus back', async ({ page }) => {
  const release = await holdSamples(page);
  await openTool(page, '/olm-converter/');
  await trySample(page).click();
  await expect(page.locator(READING)).toBeVisible();
  await page.locator('[data-tool-hero] .lead').click();
  await release();
  await expect(page.locator(GRID)).toBeVisible();
  expect(await focusAt(page, page.locator(GRID))).toBe('on it');
});

test.describe('a message on a phone', () => {
  test.use({ viewport: PHONE });

  test('that arrives leaves the focus where it was put while it was fetched', async ({ page }) => {
    await openTool(page, '/olm-converter/');
    await trySample(page).click();
    await expect(page.locator(GRID)).toBeFocused();
    await moveWhen(page, '.mail-head[aria-busy="true"]', '.mail-back button');
    await page.locator(`${GRID} [data-row="0"]`).click();
    await expect(page.locator('.mail-article')).toBeVisible();
    expect(await focusAt(page, page.locator('.mail-back button'))).toBe('on it');
  });

  test('takes the focus from a list that has gone, though a key was pressed while it was fetched', async ({ page }) => {
    await openTool(page, '/olm-converter/');
    await trySample(page).click();
    await expect(page.locator(GRID)).toBeFocused();
    await moveWhen(page, '.mail-head[aria-busy="true"]', null);
    await page.locator(`${GRID} [data-row="0"]`).click();
    await expect(page.locator('.mail-article')).toBeVisible();
    expect(await focusAt(page, page.locator('.mail-subject'))).toBe('on it');
  });
});

test('the tables of a database leave the focus where it was put as they appeared', async ({ page }) => {
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, '.workspace [role="listbox"]', '.skip-link');
  await trySample(page).click();
  await expect(workspace(page)).toBeVisible();
  expect(await focusAt(page, skipLink(page))).toBe('on it');
});

test('a database that asks for its password does not take the focus from where it was put meanwhile', async ({ page }) => {
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, READING, '.skip-link');
  await choose(page, chooseButton(page), fixture('access/members-password.mdb'));
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(await focusAt(page, skipLink(page))).toBe('on it');
});

test('Batch Replace leaves the focus where it was put as its workspace appeared', async ({ page }) => {
  await openTool(page, '/batch-replace/');
  await moveWhen(page, '.workspace [data-find-of]', '.skip-link');
  await trySample(page).click();
  await expect(workspace(page)).toBeVisible();
  expect(await focusAt(page, skipLink(page))).toBe('on it');
});

test('PayslipSplit leaves the focus where it was put as its workspace appeared', async ({ page }) => {
  await openTool(page, '/payslip-splitter/');
  await moveWhen(page, '.workspace-bar h2', '.skip-link');
  await trySample(page).click();
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeEnabled();
  expect(await focusAt(page, skipLink(page))).toBe('on it');
});

test('the pages to decide leave the focus where it was put while the payslips were found', async ({ page }) => {
  await openTool(page, '/payslip-splitter/');
  await choose(page, chooseButton(page), fixture('payslip/payroll.pdf'));
  await expect(page.getByRole('region', { name: 'Payroll PDFs' }).getByText(/, [\d,]+ pages,?$/)).toBeVisible();
  await choose(page, page.getByRole('button', { name: /^Choose a file$/ }), fixture('payslip/employees.xlsx'));
  await expect(page.getByText(/employees read from this list\./)).toBeVisible();
  await moveWhen(page, '.side-actions [role="progressbar"], .side-actions progress', '.skip-link');
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.locator('.payslip-page select')).toBeVisible();
  expect(await focusAt(page, skipLink(page))).toBe('on it');
});

/** Holds every sample back for a while, and then does not let it come. */
const failSamplesSlowly = (page: Page): Promise<unknown> =>
  page.route('**/samples/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    await route.abort();
  });

test('the panel that says a sample is on its way leaves the focus where it was put', async ({ page }) => {
  await failSamplesSlowly(page);
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, READING, '.skip-link');
  await trySample(page).click();
  await expect(page.locator(READING)).toBeVisible();
  expect(await focusAt(page, skipLink(page))).toBe('on it');
});

test('a sample that does not come leaves the focus where it was put while it was fetched', async ({ page }) => {
  await failSamplesSlowly(page);
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, READING, '.skip-link');
  await trySample(page).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await focusAt(page, skipLink(page))).toBe('on it');
});

for (const [key, what] of [
  ['Shift', 'Shift pressed'],
  ['Tab', 'Tab pressed onto a link that stays'],
] as const) {
  test(`a sample that does not come, with ${what} meanwhile, leaves the focus on what is there`, async ({ page }) => {
    await failSamplesSlowly(page);
    await openTool(page, '/access-to-excel/');
    await tabTo(page, trySample(page));
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
    if (key === 'Tab') {
      await pressTab(page);
      await expect(howLink(page)).toBeFocused();
    } else {
      await page.keyboard.press(key);
    }
    await expect(page.getByRole('alert')).toBeVisible();
    // "Cancel" has gone: the sample's button, which was pressed, is where to go on. The link is still there.
    expect(await focusAt(page, key === 'Tab' ? howLink(page) : trySample(page))).toBe('on it');
  });
}

test('a file that does not open leaves the focus where it was put while it was read', async ({ page }) => {
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, READING, '.skip-link');
  await choose(page, chooseButton(page), madeUp('budget.accdb', new Uint8Array(3_000_000).fill(1)));
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await focusAt(page, skipLink(page))).toBe('on it');
});
