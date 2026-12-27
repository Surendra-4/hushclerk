import type { Locator, Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { choose, chooseButton, madeUp, openSample, openTool, workspace } from './helpers/tool-page';

/**
 * A window that crosses the width at which the settings of Batch Replace go from beside the files to over
 * them, while the visitor is at work: a tablet that is turned on its side, or a window drawn narrower.
 */

const WIDE = { width: 1180, height: 700 };
const NARROW = { width: 820, height: 700 };
test.use({ viewport: WIDE });

const settingsFirst = (page: Page): Promise<boolean> =>
  workspace(page).evaluate((whole) => whole.querySelector('.workspace-side, .workspace-main')?.className === 'workspace-side');

async function turnTo(page: Page, size: typeof WIDE): Promise<void> {
  await page.setViewportSize(size);
  await expect.poll(() => settingsFirst(page)).toBe(size === NARROW);
}

const selection = (field: Locator): Promise<(number | null)[]> =>
  field.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]);

test('a word that is being typed goes on where it was, with what was selected in it', async ({ page }) => {
  await openSample(page, '/batch-replace/');
  const find = page.getByLabel('Find', { exact: true }).nth(1);
  await find.fill('Globex Corporation');
  await find.evaluate((input: HTMLInputElement) => input.setSelectionRange(6, 9));

  await turnTo(page, NARROW);
  await expect(find).toBeFocused();
  expect(await selection(find)).toEqual([6, 9]);
  await expect(find).toBeInViewport();
  await page.keyboard.type('X');
  // The space and two letters gave way to it.
  await expect(find).toHaveValue('GlobexXrporation');

  await turnTo(page, WIDE);
  await expect(find).toBeFocused();
  expect(await selection(find)).toEqual([7, 7]);
  await expect(find).toBeInViewport();
});

test('a long list of files and the settings beside it stay where they were scrolled to', async ({ page }) => {
  await openTool(page, '/batch-replace/');
  const files = Array.from({ length: 60 }, (_, index) => madeUp(`Letter ${String(index).padStart(2, '0')}.docx`, 'not a document'));
  await choose(page, chooseButton(page), files);
  const list = page.getByRole('grid', { name: 'Files' });
  await expect(list).toBeVisible();
  const settings = page.locator('.side-scroll');
  await page.getByText('Options', { exact: true }).click();

  const top = (box: Locator): Promise<number> => box.evaluate((each) => Math.round(each.scrollTop));
  await list.evaluate((box) => box.scrollTo({ top: 400 }));
  await settings.evaluate((box) => box.scrollTo({ top: 60 }));
  // It is heard of a frame later, as it is for a visitor.
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));

  await turnTo(page, NARROW);
  expect(await top(list)).toBe(400);
  const first = await list.locator('[data-row]:not([data-sizer])').first().getAttribute('data-row');
  expect(Number(first)).toBeGreaterThan(0);

  await turnTo(page, WIDE);
  expect(await top(list)).toBe(400);
  expect(await top(settings)).toBe(60);
});
