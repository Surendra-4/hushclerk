import type { Locator, Page } from '@playwright/test';
import { routes } from '../../src/config/routes';
import { currencyWords } from '../../src/content/pricing';
import { mintTestLicence } from '../helpers/licence';
import { expect, test } from '../helpers/test';
import { chooseButton, fixture, openTool, still, trySample, workspace } from '../helpers/tool-page';

const button = (page: Page, name: string | RegExp): Locator => page.getByRole('button', { name, exact: typeof name === 'string' });

const sideways = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** Turns the device on its side, or back. */
async function turn(page: Page): Promise<void> {
  const size = page.viewportSize();
  if (size === null) throw new Error('The device has no size');
  await page.setViewportSize({ width: size.height, height: size.width });
}

test('no page is wider than the screen, upright or on its side', async ({ page }) => {
  const wide: string[] = [];
  for (const path of [...routes, '/no-such-page/']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    for (const way of ['upright', 'on its side']) {
      const over = await sideways(page);
      if (over > 0) wide.push(`${path} ${way}: ${over} pixels too wide`);
      await turn(page);
    }
  }
  expect(wide).toEqual([]);
});

test('the pointer is a finger, and what it has to hit is large enough for one', async ({ page }) => {
  await openTool(page, '/batch-replace/');
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  await trySample(page).tap();
  await expect(workspace(page)).toBeVisible();
  await still(page);

  const small = await page.locator('button, a[href], input, select, textarea, summary').evaluateAll((all) =>
    all.flatMap((each) => {
      if (!each.checkVisibility({ visibilityProperty: true }) || each.closest('.sr-only, .skip-link') !== null) return [];
      // A box in a label is as large as its label, and a link in a sentence as its line.
      const target = each.closest('label') ?? each;
      if (getComputedStyle(target).display === 'inline') return [];
      const { width, height } = target.getBoundingClientRect();
      return width >= 24 && height >= 24 ? [] : [`${each.textContent.trim() || each.getAttribute('aria-label')}: ${width} by ${height}`];
    }),
  );
  expect(small).toEqual([]);

  // Safari on a phone zooms into a field with smaller letters, and does not zoom out again.
  const letters = await page.locator('input[type="text"], input[type="search"], textarea, select').evaluateAll((all) =>
    all.map((each) => Number.parseFloat(getComputedStyle(each).fontSize)),
  );
  expect(letters.length).toBeGreaterThan(0);
  expect(Math.min(...letters)).toBeGreaterThanOrEqual(16);
});

test('the two buttons of the header are a finger wide each, and do not get in each other’s way', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all']));
  // The narrowest phone there is, with the longest words the button has.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/batch-replace/', { waitUntil: 'networkidle' });
  const [licence, menu] = [button(page, 'Licence active'), button(page, 'Menu')];
  await expect(licence).toBeVisible();
  expect(await sideways(page)).toBe(0);

  /** How far from its middle, up, down and to the sides, a press still lands on a button. */
  const reach = (each: Locator): Promise<{ across: number; down: number }> =>
    each.evaluate((target) => {
      const { left, top, width, height } = target.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      const hit = (dx: number, dy: number): boolean => target.contains(document.elementFromPoint(x + dx, y + dy));
      const far = (dx: number, dy: number): number => {
        let steps = 0;
        while (steps < 200 && hit(dx * (steps + 1), dy * (steps + 1))) steps++;
        return steps;
      };
      return { across: far(-1, 0) + far(1, 0) + 1, down: far(0, -1) + far(0, 1) + 1 };
    });
  for (const each of [licence, menu]) {
    const { across, down } = await reach(each);
    expect(across).toBeGreaterThanOrEqual(44);
    expect(down).toBeGreaterThanOrEqual(44);
  }
  // What is drawn has not grown.
  expect((await menu.boundingBox())?.height).toBe(32);
});

test('the menu behind the button of the header opens, leads on and closes', async ({ page }) => {
  await page.goto('/', { waitUntil: 'networkidle' });
  const menu = page.locator('#site-menu');
  await button(page, 'Menu').tap();
  await expect(menu).toBeVisible();
  // A tap beside it closes it, and does nothing else.
  await page.locator('h1').tap({ force: true });
  await expect(menu).toBeHidden();
  await expect(page).toHaveURL(/\/$/);

  await button(page, 'Menu').tap();
  await menu.getByRole('link', { name: 'Schedule Viewer' }).tap();
  await expect(page).toHaveURL(/\/xer-viewer\/$/);
  await expect(page.locator('#site-menu')).toBeHidden();
});

test('the pricing page changes its currency at a tap, and back', async ({ page }) => {
  await page.goto('/pricing/', { waitUntil: 'networkidle' });
  // Both currencies are in the line, and one of them is drawn.
  const shown = async (): Promise<string> => (await page.locator('.currency-line [role="status"]').innerText()).trim();
  const before = await shown();
  const [other] = [currencyWords.USD.shown, currencyWords.INR.shown].filter((words) => words !== before);
  await page.locator('[data-currency-switch]').tap();
  await expect.poll(shown).toBe(other);
  await page.locator('[data-currency-switch]').tap();
  await expect.poll(shown).toBe(before);
  expect(await sideways(page)).toBe(0);
});

test('what the site keeps in the browser is removed at a tap and an answer', async ({ page }) => {
  await page.goto('/privacy/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('odt.currency', 'INR'));
  await page.reload({ waitUntil: 'networkidle' });
  const foot = page.locator('.saved-foot');
  await button(page, 'Remove all of it').tap();
  await expect(foot.getByRole('button', { name: 'Keep' })).toBeInViewport({ ratio: 1 });
  expect(await sideways(page)).toBe(0);
  await foot.getByRole('button', { name: 'Remove', exact: true }).tap();
  await expect(foot.getByText('Removed: the currency you chose.')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => localStorage.getItem('odt.currency'))).toBeNull();
  expect(await sideways(page)).toBe(0);
});

/** Taps what downloads, and waits for the file and for the word that it came. */
async function download(page: Page, pressed: Locator, name: string | RegExp): Promise<void> {
  const started = page.waitForEvent('download');
  await pressed.tap();
  expect((await started).suggestedFilename()).toMatch(name);
  // Said where it can be read at once, and not above or below the screen.
  await expect(page.locator('.side-outcome').getByText(/ was downloaded$/)).toBeInViewport({ ratio: 1 });
  // And all of it clear of the action that rides at the foot.
  const covered = (): Promise<number> =>
    page.evaluate(() => {
      const [said, action] = ['.side-outcome', '.side-actions'].map((name) => document.querySelector(name)?.getBoundingClientRect());
      return Math.max(0, Math.round((said?.bottom ?? 0) - (action?.top ?? 0)));
    });
  await expect.poll(covered).toBe(0);
}

async function sample(page: Page, path: string): Promise<void> {
  await openTool(page, path);
  await trySample(page).tap();
  await expect(workspace(page)).toBeVisible();
  await still(page);
  expect(await sideways(page)).toBe(0);
}

test.describe('the sample, by touch, as far as the first file', () => {
  test('in Batch Replace', async ({ page }) => {
    await sample(page, '/batch-replace/');
    await button(page, 'Preview changes').tap();
    await expect(page.getByText('23 matches in all 3 files', { exact: true })).toBeVisible();
    await page.getByRole('checkbox', { name: /^Replace “Acme Pvt Ltd”/ }).first().tap();
    await expect(page.getByText('1 match switched off')).toBeVisible();
    await download(page, button(page, 'Replace and download'), 'updated-files.zip');
    expect(await sideways(page)).toBe(0);
  });

  test('in Access to Excel', async ({ page }) => {
    await sample(page, '/access-to-excel/');
    await expect(page.getByRole('grid').locator('[data-row="0"]')).toBeVisible();
    await button(page, 'All tables').tap();
    await download(page, page.locator('.side-actions').getByRole('button', { name: /^Download/ }), /\.xlsx$/);
    expect(await sideways(page)).toBe(0);
  });

  test('in the Mailbox Converter', async ({ page }) => {
    await sample(page, '/olm-converter/');
    const list = page.getByRole('grid', { name: 'Messages' });
    await list.locator('[data-row="0"]').tap();
    await expect(page.locator('.mail-article')).toBeVisible();
    const back = button(page, 'Back to the list');
    // On a phone the message has taken the place of the list.
    if (await back.isVisible()) {
      await expect(list).toBeHidden();
      await back.tap();
    }
    await expect(list).toBeVisible();
    await list.getByRole('checkbox').first().tap();
    await expect(page.locator('.mail-list-status')).toContainText('1 ticked');
    await download(page, page.locator('.side-actions').getByRole('button', { name: /^Download/ }), /\.zip$/);
    expect(await sideways(page)).toBe(0);
  });

  test('in the Schedule Viewer', async ({ page }) => {
    await sample(page, '/xer-viewer/');
    const chart = page.getByRole('img', { name: 'Gantt chart of the activities in the table' });
    const box = await chart.boundingBox();
    if (box === null) throw new Error('The chart is not drawn');
    // A tap on the chart chooses the row it lands on.
    await chart.tap({ position: { x: box.width / 2, y: box.height / 2 } });
    await expect(page.getByRole('treegrid').locator('[aria-selected="true"]')).toHaveCount(1);
    await button(page, 'Download Excel workbook').tap();
    await expect(page.locator('.unlock')).toBeVisible();
    expect(await sideways(page)).toBe(0);
  });

  test('in PayslipSplit', async ({ page }) => {
    await sample(page, '/payslip-splitter/');
    const split = button(page, 'Split and download');
    await expect(split).toBeEnabled();
    await page.getByRole('grid').locator('[data-row="0"]').tap();
    await expect(page.locator('.payslip-page-view img')).toBeVisible();
    await download(page, split, /\.zip$/);
    expect(await sideways(page)).toBe(0);
  });
});

test.describe('the file dialog', () => {
  for (const [path, file, several, types] of [
    ['/batch-replace/', 'replace/Company files/Letters/Offer letter.docx', true, '.docx'],
    ['/access-to-excel/', 'access/every-type.accdb', false, '.accdb,.mdb'],
    ['/olm-converter/', '', false, '.olm'],
    ['/xer-viewer/', 'xer/synthetic.xer', false, '.xer'],
    ['/payslip-splitter/', 'payslip/payroll.pdf', false, '.pdf'],
  ] as const) {
    test(`of ${path} opens at a tap, asks for the right files, and what is chosen opens`, async ({ page }) => {
      await openTool(page, path);
      const opening = page.waitForEvent('filechooser');
      await chooseButton(page).tap();
      const chooser = await opening;
      expect(chooser.isMultiple()).toBe(several);
      expect(await chooser.element().getAttribute('accept')).toContain(types);
      if (file === '') return;
      await chooser.setFiles(fixture(file));
      await expect(workspace(page)).toBeVisible();
      expect(await sideways(page)).toBe(0);
    });
  }
});
