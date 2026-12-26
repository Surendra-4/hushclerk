import type { Page } from '@playwright/test';
import { routes } from '../src/config/routes';
import { brokenRules, faintText, nameless } from './helpers/axe';
import { walks } from './helpers/screens';
import { expect, test } from './helpers/test';

/**
 * The rules of WCAG 2.1, levels A and AA, that a machine can check, and a few more (helpers/axe.ts), on every
 * page and in every state of every tool, in a wide window and in a phone's. What a machine cannot tell is in keyboard.spec.ts and
 * announcements.spec.ts, and with a person who uses a screen reader.
 */

// Markup and colours are the same in every browser, and going through every state takes minutes.
test.skip(({ browserName }) => browserName !== 'chromium', 'The rules are about the page and not the browser: one is enough');

/** Everything wrong with the page as it stands, without ending the test, so that one run tells of every state. */
async function expectNothingWrong(page: Page, state: string): Promise<void> {
  expect.soft(await brokenRules(page), `${state}: rules that are broken`).toEqual([]);
  expect.soft(await faintText(page), `${state}: text too faint to read`).toEqual([]);
  expect.soft(await nameless(page), `${state}: without a name`).toEqual([]);
}

for (const [device, viewport] of [
  ['a laptop', { width: 1280, height: 900 }],
  ['a phone', { width: 390, height: 844 }],
] as const) {
  test.describe(`in the window of ${device}`, () => {
    // Nothing is caught halfway through a movement.
    test.use({ viewport, contextOptions: { reducedMotion: 'reduce' } });

    for (const path of [...routes, '/no-such-page/']) {
      test(`${path} breaks no rule`, async ({ page }) => {
        await page.goto(path, { waitUntil: 'networkidle' });
        await expectNothingWrong(page, 'as it opens');
        await page.locator('.faq details').evaluateAll((all) => all.forEach((each) => each.setAttribute('open', '')));
        await expectNothingWrong(page, 'with every answer open');
        const menu = page.getByRole('button', { name: 'Menu', exact: true });
        if (await menu.isVisible()) {
          await menu.click();
          await expectNothingWrong(page, 'with the menu open');
        }
      });
    }

    for (const { name, go } of walks) {
      test(`${name} breaks no rule in any state`, async ({ page }) => {
        test.slow();
        await go(page, (state) => expectNothingWrong(page, state));
      });
    }
  });
}
