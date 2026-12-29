import type { Locator, Page } from '@playwright/test';
import { pressTab } from './helpers/keys';
import { expect, test } from './helpers/test';
import { choose, chooseButton, fixture, madeUp, openTool, trySample, workspace } from './helpers/tool-page';

/**
 * A tool moves the focus to what it has read or made: the list of a mailbox, the first field of a job, a
 * password. That can come long after it was asked for. Whoever has meanwhile put the focus somewhere, typed
 * or pressed a key keeps their place.
 */

test.use({ contextOptions: { reducedMotion: 'reduce' } });

const PHONE = { width: 390, height: 844 };
const GRID = '.mail-workspace [role="grid"]';
const FILTER = '.mail-list input[type="search"]';
/** The panel that says a file is being read, or a sample fetched. */
const READING = '.dropzone[aria-busy="true"]';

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
        dispatchEvent(new KeyboardEvent('keydown', { key: target === null ? 'ArrowDown' : 'Tab' }));
        if (target !== null) document.querySelector<HTMLElement>(target)!.focus();
        Reflect.set(window, 'put', document.activeElement);
      });
      watch.observe(document, { subtree: true, childList: true, attributes: true });
    },
    { sign, target },
  );
}

/** Until whatever was on its way to the page, and what follows from it, has come. */
const settled = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 250))));

/** Whether the focus is still where it was put. */
async function stillThere(page: Page): Promise<boolean> {
  await settled(page);
  return page.evaluate(() => {
    const put = Reflect.get(window, 'put') as Element | undefined;
    if (put === undefined) throw new Error('The focus was never put anywhere');
    return document.activeElement === put;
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
        expect(await stillThere(page)).toBe(true);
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
  expect(await stillThere(page)).toBe(true);
  await page.keyboard.type('Price');
  await expect(page.locator(FILTER)).toHaveValue('Price');
});

/** Whether what has appeared has taken the focus, or anything in it. */
async function took(page: Page, result: Locator): Promise<boolean> {
  await settled(page);
  return result.evaluate((each) => each.contains(document.activeElement));
}

test('a key pressed while a mailbox is on its way keeps its list from taking the focus', async ({ page }) => {
  await openTool(page, '/olm-converter/');
  await moveWhen(page, READING, null);
  await trySample(page).click();
  await expect(page.locator(GRID)).toBeVisible();
  expect(await took(page, page.locator(GRID))).toBe(false);
});

test('a mailbox has the focus on its list where nothing was pressed or focused after it was asked for', async ({ page }) => {
  await openTool(page, '/olm-converter/');
  await trySample(page).click();
  await expect(page.locator(GRID)).toBeFocused();

  await openTool(page, '/olm-converter/');
  await trySample(page).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(GRID)).toBeFocused();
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
    expect(await stillThere(page)).toBe(true);
  });
});

test('the tables of a database leave the focus where it was put as they appeared', async ({ page }) => {
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, '.workspace [role="listbox"]', '.skip-link');
  await trySample(page).click();
  await expect(workspace(page)).toBeVisible();
  expect(await stillThere(page)).toBe(true);
});

test('a database that asks for its password does not take the focus from where it was put meanwhile', async ({ page }) => {
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, READING, '.skip-link');
  await choose(page, chooseButton(page), fixture('access/members-password.mdb'));
  await expect(page.getByLabel('Password')).toBeVisible();
  expect(await stillThere(page)).toBe(true);
});

test('Batch Replace leaves the focus where it was put as its workspace appeared', async ({ page }) => {
  await openTool(page, '/batch-replace/');
  await moveWhen(page, '.workspace [data-find-of]', '.skip-link');
  await trySample(page).click();
  await expect(workspace(page)).toBeVisible();
  expect(await stillThere(page)).toBe(true);
});

test('PayslipSplit leaves the focus where it was put as its workspace appeared', async ({ page }) => {
  await openTool(page, '/payslip-splitter/');
  await moveWhen(page, '.workspace-bar h2', '.skip-link');
  await trySample(page).click();
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeEnabled();
  expect(await stillThere(page)).toBe(true);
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
  expect(await stillThere(page)).toBe(true);
});

test('a schedule that appears leaves alone the focus of one who pressed a key while it was on its way', async ({ page }) => {
  await openTool(page, '/xer-viewer/');
  await moveWhen(page, READING, null);
  await trySample(page).click();
  const activities = page.getByRole('treegrid', { name: 'Activities' });
  await expect(activities).toBeVisible();
  expect(await took(page, activities)).toBe(false);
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
  expect(await stillThere(page)).toBe(true);
});

test('a sample that does not come leaves the focus where it was put while it was fetched', async ({ page }) => {
  await failSamplesSlowly(page);
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, READING, '.skip-link');
  await trySample(page).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await stillThere(page)).toBe(true);
});

test('a file that does not open leaves the focus where it was put while it was read', async ({ page }) => {
  await openTool(page, '/access-to-excel/');
  await moveWhen(page, READING, '.skip-link');
  await choose(page, chooseButton(page), madeUp('budget.accdb', new Uint8Array(3_000_000).fill(1)));
  await expect(page.getByRole('alert')).toBeVisible();
  expect(await stillThere(page)).toBe(true);
});
