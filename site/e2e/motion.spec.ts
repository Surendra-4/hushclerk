import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { choose, chooseButton, fixture, holdSamples, madeUp, openTool, trySample, workspace } from './helpers/tool-page';

/** For whoever is made unwell by movement, and has told their device so. */

/** Notes the longest movement the page makes, in milliseconds, and every scroll it asks to be smooth. */
async function watchMovement(page: Page): Promise<() => Promise<{ longest: number; smooth: number }>> {
  await page.addInitScript(() => {
    const seen = { longest: 0, smooth: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const look = (): void => {
      for (const animation of document.getAnimations()) {
        const { activeDuration } = animation.effect?.getComputedTiming() ?? {};
        seen.longest = Math.max(seen.longest, Number(activeDuration ?? 0));
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
    const scroll = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (options) {
      if (typeof options === 'object' && options.behavior === 'smooth') seen.smooth++;
      scroll.call(this, options);
    };
  });
  return () => page.evaluate(() => (window as unknown as { seen: { longest: number; smooth: number } }).seen);
}

/** Waits on a sample, opens files, previews them and goes to the notes under the list: everything that moves in a tool. */
async function goThroughTool(page: Page): Promise<void> {
  await openTool(page, '/batch-replace/');
  const release = await holdSamples(page);
  await trySample(page).click();
  await expect(page.locator('.dropzone .spinner')).toBeVisible();
  await page.waitForTimeout(300);
  await release();
  await expect(workspace(page)).toBeVisible();
  await page.getByRole('button', { name: 'Start over' }).click();
  await choose(page, chooseButton(page), [
    madeUp('Offer letter.docx', await readFile(fixture('replace/Company files/Letters/Offer letter.docx'))),
    madeUp('old.doc', 'an old letter'),
  ]);
  await expect(workspace(page)).toBeVisible();
  await page.getByText('Options', { exact: true }).click();
  await page.getByLabel('Find', { exact: true }).first().fill('Acme Pvt Ltd');
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await page.getByRole('button', { name: '1 thing to check' }).click();
  await expect(page.getByRole('heading', { name: 'Things to check' })).toBeFocused();
}

test.describe('with less movement asked for', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('nothing on the page moves', async ({ page }) => {
    const movement = await watchMovement(page);
    await goThroughTool(page);
    const { longest, smooth } = await movement();
    // An animation lasts a thousandth of a second, which is no movement and still tells the page that it has ended.
    expect(longest).toBeLessThanOrEqual(1);
    expect(smooth).toBe(0);
  });
});

test('without that, changes of state are eased and a spinner turns', async ({ page }) => {
  const movement = await watchMovement(page);
  await goThroughTool(page);
  const { longest, smooth } = await movement();
  expect(longest).toBeGreaterThan(100);
  expect(smooth).toBe(1);
});
