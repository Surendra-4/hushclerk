import type { Page } from '@playwright/test';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';
import { openSample, still } from './helpers/tool-page';

/**
 * The notice of a finished job stands at the end of the settings, which scroll in themselves beside the
 * work. The room they have changes as the page is scrolled and as the window changes its size: what was
 * brought into view stays in view then, until the visitor has scrolled the settings themselves.
 */

test.use({ viewport: { width: 1440, height: 900 } });

interface Job {
  tool: string;
  path: string;
  /** What the job needs before the page is opened. */
  arrange?: (page: Page) => Promise<void>;
  finish: (page: Page) => Promise<void>;
}

const TOOLS: readonly Job[] = [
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
  {
    tool: 'Schedule Viewer',
    path: '/xer-viewer/',
    // The export is a paid one.
    arrange: async (page) => {
      await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all'], 'month'));
    },
    finish: (page) => page.getByRole('button', { name: 'Download Excel workbook' }).click(),
  },
];

/** How many pixels of the notice are cut off: above the part of the settings that scrolls, or under its foot. */
const hidden = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const [panel, notice] = ['.side-scroll', '.side-outcome'].map((name) => document.querySelector(name)!.getBoundingClientRect());
    return Math.round(Math.max(0, panel.top - notice.top, notice.bottom - panel.bottom));
  });

/** How much of the notice is cut off beyond what its height and the room for it make unavoidable. */
const cutWithoutNeed = (page: Page): Promise<number> =>
  page.evaluate(() => {
    const [panel, notice] = ['.side-scroll', '.side-outcome'].map((name) => document.querySelector(name)!.getBoundingClientRect());
    const cut = Math.max(0, panel.top - notice.top) + Math.max(0, notice.bottom - panel.bottom);
    return Math.round(cut - Math.max(0, notice.height - panel.height));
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

/** Does a tool's job on its sample, up to the notice that says how it ended. */
async function finishJob(page: Page, { path, arrange, finish }: Job): Promise<void> {
  await arrange?.(page);
  await openSample(page, path);
  await finish(page);
  await expect(page.locator('.side-outcome').getByText(/ was downloaded$/)).toBeVisible();
  await still(page);
  await settled(page);
}

/** Puts the pointer in the margin of the settings, where a wheel scrolls them and nothing inside them. */
async function pointAtSettings(page: Page): Promise<void> {
  const panel = await page.locator('.side-scroll').boundingBox();
  await page.mouse.move(panel!.x + 8, panel!.y + panel!.height / 2);
}

for (const job of TOOLS) {
  const { tool } = job;

  test(`${tool}: the finished notice stays whole as its room changes, until the settings are scrolled`, async ({ page }) => {
    await finishJob(page, job);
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

    // The visitor scrolls the settings by hand, back to their start.
    await pointAtSettings(page);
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

  // A browser may move the settings by itself as their room changes: Chromium, holding on to what was in view,
  // puts them back where they stood before the room grew.
  for (const heights of [[900, 760, 900, 700], [900, 760, 640, 900, 560, 820, 500]]) {
    test(`${tool}: the finished notice stays whole in windows ${heights.join(', ')} pixels high`, async ({ page }) => {
      await finishJob(page, job);
      await scrollPage(page, 0);
      for (const height of heights) {
        await page.setViewportSize({ width: 1440, height });
        await settled(page);
        expect(await cutWithoutNeed(page), `in a window ${height} pixels high`).toBe(0);
      }
    });
  }

  test(`${tool}: a pixel at a time by hand is enough to end the keeping of the finished notice`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 700 });
    await finishJob(page, job);
    await scrollPage(page, 0);
    const kept = await scrolled(page);
    expect(kept).toBeGreaterThan(40);

    // As a slow drag on a trackpad or a screen comes.
    await pointAtSettings(page);
    for (let step = 0; step < 40; step++) {
      await page.mouse.wheel(0, -1);
      await page.evaluate(() => new Promise(requestAnimationFrame));
    }
    await settled(page);
    const byHand = await scrolled(page);
    expect(byHand).toBeLessThan(kept);

    // Settings that were still kept would be pulled back by a change of their room.
    await scrollPage(page, 30);
    await scrollPage(page, 0);
    expect(await scrolled(page)).toBe(byHand);
  });
}

test('the finished notice is no longer kept once it has gone', async ({ page }) => {
  // Counts who watches the size of the settings, which only the keeping does.
  await page.addInitScript(() => {
    const watching = new Set<ResizeObserver>();
    Reflect.set(window, 'watchingSettings', () => watching.size);
    const { observe, disconnect } = ResizeObserver.prototype;
    ResizeObserver.prototype.observe = function (this: ResizeObserver, target: Element, options?: ResizeObserverOptions) {
      if (target.matches('.side-scroll')) watching.add(this);
      observe.call(this, target, options);
    };
    ResizeObserver.prototype.disconnect = function (this: ResizeObserver) {
      watching.delete(this);
      disconnect.call(this);
    };
  });
  const watching = (): Promise<number> => page.evaluate(() => (Reflect.get(window, 'watchingSettings') as () => number)());

  await finishJob(page, TOOLS[0]);
  expect(await watching()).toBe(1);

  // Another pattern takes the last split's notice away. It is put into its field without a press or a scroll.
  await page.getByRole('textbox', { name: 'Pattern' }).evaluate((field: HTMLInputElement) => {
    field.value = '{name}.pdf';
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.locator('.side-outcome')).toHaveCount(0);
  await expect.poll(watching).toBe(0);
});
