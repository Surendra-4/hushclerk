import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { routes } from '../src/config/routes';
import { walks } from './helpers/screens';
import { expect, test as base } from './helpers/test';

/**
 * Room for whoever cannot read small letters, or letters that stand close. At four times its size a page
 * has 320 pixels of width, and with the browser's own text set twice as large, which is what every size on
 * the site is counted in, a window holds half as much. Some set more space between letters, words and
 * lines: as much as WCAG names. Each way a page is read by scrolling one way only, in every state of every
 * tool, and no button or heading has its words cut off.
 */

const test = base.extend<{ letters: number; spaced: boolean }>({
  letters: [16, { option: true }],
  spaced: [false, { option: true }],
  page: async ({ page, spaced }, use) => {
    if (spaced) {
      await page.addInitScript(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(
          '* { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important } p { margin-block-end: 2em !important }',
        );
        document.adoptedStyleSheets = [sheet];
      });
    }
    await use(page);
  },
  // A browser takes the size of its letters as it starts, so one with other letters is a browser of its own.
  context: async ({ letters, context, baseURL, viewport }, use) => {
    if (letters === 16) {
      await use(context);
      return;
    }
    const browser = await chromium.launch({ args: [`--blink-settings=defaultFontSize=${letters}`] });
    await use(await browser.newContext({ baseURL, viewport, reducedMotion: 'reduce' }));
    await browser.close();
  },
});

function wrongWithRoom(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const wrong: string[] = [];
    const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
    if (over > 0) {
      const wide = [...document.querySelectorAll('body *')].filter((each) => {
        const { left, right, width } = each.getBoundingClientRect();
        return width > 1 && left >= 0 && right + scrollX > innerWidth + 1 && each.closest('.scroll, .grid, .sr-only') === null;
      });
      const names = wide.map((each) => `${each.tagName.toLowerCase()}.${each.getAttribute('class') ?? ''}`);
      wrong.push(`the page scrolls sideways by ${over} pixels, for ${[...new Set(names)].slice(0, 6).join(', ')}`);
    }
    for (const each of document.querySelectorAll<HTMLElement>('.btn, .chip, .segmented > button, .badge, h1, h2, h3, summary')) {
      if (!each.checkVisibility({ visibilityProperty: true }) || each.closest('.sr-only') !== null) continue;
      // A name that is cut short with dots has the whole of it in its tooltip.
      if (getComputedStyle(each).textOverflow === 'ellipsis') continue;
      if (each.scrollWidth > each.clientWidth + 1) {
        wrong.push(`“${each.textContent.trim().slice(0, 50)}” does not fit in its ${each.className || each.tagName.toLowerCase()}`);
      }
    }
    // A word of a button that could have had a line of its own is not broken in two.
    for (const each of document.querySelectorAll('.segmented > button, .notice-actions > .btn')) {
      if (!each.checkVisibility({ visibilityProperty: true })) continue;
      for (const text of [...each.childNodes].filter((node) => node instanceof Text)) {
        for (const { 0: word, index } of text.data.matchAll(/[^\s-]+/g)) {
          const range = document.createRange();
          range.setStart(text, index);
          range.setEnd(text, index + word.length);
          if (new Set([...range.getClientRects()].map(({ top }) => Math.round(top))).size > 1) wrong.push(`“${word}” is broken in two`);
        }
      }
    }
    // The matches of Batch Replace fit the phone, and are not cut off at its edge.
    const matches = document.querySelector('.replace-preview .grid');
    if (matches !== null && innerWidth === 320 && matches.scrollWidth > matches.clientWidth) {
      wrong.push(`the matches are ${matches.scrollWidth - matches.clientWidth} pixels wider than their box`);
    }
    // And what each of them becomes can be read to its end.
    if (innerWidth === 320) {
      for (const becomes of document.querySelectorAll('.replace-text > ins')) {
        const box = becomes.parentElement?.getBoundingClientRect();
        const end = [...becomes.getClientRects()].at(-1);
        if (box !== undefined && end !== undefined && (end.bottom > box.bottom + 1 || end.right > box.right + 1)) {
          wrong.push(`“${becomes.textContent}” is cut off`);
        }
      }
    }
    return wrong;
  });
}

for (const [what, letters, spaced, viewport] of [
  ['at four times its size', 16, false, { width: 320, height: 512 }],
  ['with letters twice as large', 32, false, { width: 1280, height: 900 }],
  ['with letters twice as large, on a phone', 32, false, { width: 390, height: 844 }],
  ['with more space between letters, words and lines', 16, true, { width: 1280, height: 900 }],
] as const) {
  test.describe(what, () => {
    test.use({ letters, spaced, viewport, contextOptions: { reducedMotion: 'reduce' } });

    test('every page has room for its words', async ({ page }) => {
      for (const path of [...routes, '/no-such-page/']) {
        await page.goto(path, { waitUntil: 'networkidle' });
        expect(await page.evaluate(() => Number.parseFloat(getComputedStyle(document.documentElement).fontSize))).toBe(letters);
        await page.locator('.faq details').evaluateAll((all) => all.forEach((each) => each.setAttribute('open', '')));
        expect.soft(await wrongWithRoom(page), path).toEqual([]);
      }
    });

    for (const { name, go } of walks) {
      test(`${name} has room for its words in every state`, async ({ page }) => {
        test.slow();
        await go(page, async (state) => {
          expect.soft(await wrongWithRoom(page), state).toEqual([]);
        });
      });
    }
  });
}
