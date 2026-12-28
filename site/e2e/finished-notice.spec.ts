import type { Page } from '@playwright/test';
import { expect, test } from './helpers/test';
import { openSample, still } from './helpers/tool-page';

/**
 * The notice of a finished job stands at the end of the settings, which scroll in themselves beside the
 * work. The room they have changes as the page is scrolled and as the window changes its size: what was
 * brought into view stays in view then, until the visitor has scrolled the settings themselves.
 */

test.use({ viewport: { width: 1440, height: 900 } });

const TOOLS: readonly { tool: string; path: string; finish: (page: Page) => Promise<void> }[] = [
  {
    tool: 'PayslipSplit',
    path: '/payslip-splitter/',
    finish: (page) => page.getByRole('button', { name: 'Split and download' }).click(),
  },
  {
    tool: 'Batch Replace',
    path: '/batch-replace/',
    finish: async (page) => {
      await page.getByRole('button', { name: 'Preview changes' }).click();
      await page.getByRole('button', { name: 'Replace and download' }).click();
    },
  },
];

/** How many pixels of the notice are cut off: above the part of the settings that scrolls, or under its foot. */
const hidden = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const [panel, notice] = ['.side-scroll', '.side-outcome'].map((name) => document.querySelector(name)!.getBoundingClientRect());
    return Math.round(Math.max(0, panel.top - notice.top, notice.bottom - panel.bottom));
  });

const room = (page: Page): Promise<number> => page.locator('.side-scroll').evaluate((panel) => panel.clientHeight);
const scrolled = (page: Page): Promise<number> => page.locator('.side-scroll').evaluate((panel) => panel.scrollTop);

/** Until what a scroll or a new size set off has been laid out, and whoever watches for it has been told. */
const settled = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 100)))));

async function scrollPage(page: Page, top: number): Promise<void> {
  await page.evaluate((to) => scrollTo({ top: to, behavior: 'instant' }), top);
  await settled(page);
}

for (const { tool, path, finish } of TOOLS) {
  test(`${tool}: the finished notice stays whole as its room changes, until the settings are scrolled`, async ({ page }) => {
    await openSample(page, path);
    await finish(page);
    await expect(page.locator('.side-outcome').getByText(/ was downloaded$/)).toBeVisible();
    await still(page);
    await settled(page);
    expect(await hidden(page)).toBe(0);

    // The page had moved to the tool. Back at its top the settings start lower, and have less room.
    const pinned = await room(page);
    await scrollPage(page, 0);
    await expect.poll(() => room(page)).toBeLessThan(pinned);
    await settled(page);
    expect(await hidden(page)).toBe(0);
    // Only the settings have moved: the page is where the visitor put it.
    expect(await page.evaluate(() => scrollY)).toBe(0);

    // A window that gets lower takes room as well.
    await page.setViewportSize({ width: 1440, height: 760 });
    await settled(page);
    expect(await hidden(page)).toBe(0);
    await page.setViewportSize({ width: 1440, height: 900 });
    await settled(page);
    expect(await hidden(page)).toBe(0);

    // The visitor scrolls the settings by hand, back to their start: the pointer is in the margin of the panel.
    const panel = await page.locator('.side-scroll').boundingBox();
    await page.mouse.move(panel!.x + 8, panel!.y + panel!.height / 2);
    await page.mouse.wheel(0, -4000);
    await expect.poll(() => scrolled(page)).toBe(0);
    await settled(page);
    expect(await scrolled(page)).toBe(0);

    // From then on nothing moves them, whatever happens to their room.
    await scrollPage(page, 400);
    await scrollPage(page, 0);
    expect(await scrolled(page)).toBe(0);
    expect(await hidden(page)).toBeGreaterThan(0);
  });
}
