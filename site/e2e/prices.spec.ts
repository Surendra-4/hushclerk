import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { routes } from '../src/config/routes';
import {
  buyLabel,
  currencies,
  currencyWords,
  formatPrice,
  notOnSale,
  offers,
  startingOffer,
} from '../src/content/pricing';
import { seePlans } from '../src/content/shared';
import type { Currency, Offer } from '../src/content/types';
import { expect, test } from './helpers/test';

const SCHEDULE = fileURLToPath(new URL('./fixtures/xer/synthetic.xer', import.meta.url));

const amountsOf = (currency: Currency): string[] => offers.map(({ prices }) => formatPrice(prices[currency]));
const startingAmount = (currency: Currency): string => formatPrice(startingOffer.prices[currency]);
/** Where build-for-tests.ts has the buy button of a plan lead. */
const checkoutOf = ({ plan }: Offer, currency: Currency): string =>
  `https://checkout.example/${plan}-${currency.toLowerCase()}`;
const other = (currency: Currency): Currency => (currency === 'USD' ? 'INR' : 'USD');

/** Every price in a text, in whichever currency. */
const pricesIn = (text: string): string[] => text.match(/[$₹]\d[\d,]*/g) ?? [];

/** The prices a visitor sees in `part` of the page, and the ones a screen reader is given there. */
const seen = async (part: Locator): Promise<string[]> => pricesIn(await part.innerText());
const heard = async (part: Locator): Promise<string[]> => pricesIn(await part.ariaSnapshot());

const main = (page: Page): Locator => page.locator('main');
const priceBox = (page: Page): Locator => page.locator('#pricing');
const unlockPanel = (page: Page): Locator => page.locator('.unlock');
const switchTo = (page: Page, currency: Currency): Locator =>
  page.getByRole('button', { name: currencyWords[other(currency)].change, exact: true });

/** Opens a schedule and reaches for the critical path, which is where the free part of that tool ends. */
async function reachUnlockPanel(page: Page): Promise<void> {
  await page.goto('/xer-viewer/', { waitUntil: 'networkidle' });
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose a file' }).click();
  await (await chooser).setFiles(SCHEDULE);
  await page.getByRole('switch', { name: 'Mark critical activities' }).click();
  await expect(unlockPanel(page)).toBeVisible();
}

// Set to India's time zone, Chromium calls it Asia/Calcutta, and Firefox and WebKit call it
// Asia/Kolkata: between them they test both names.
for (const [timezoneId, currency] of [
  ['Asia/Kolkata', 'INR'],
  ['Europe/London', 'USD'],
  ['America/New_York', 'USD'],
] as const) {
  test.describe(`on a device set to ${timezoneId}`, () => {
    test.use({ timezoneId });

    test(`the pricing page sells in ${currency} and in nothing else`, async ({ page }) => {
      await page.goto('/pricing/');
      expect(await seen(main(page))).toEqual(amountsOf(currency));
      expect(await heard(main(page))).toEqual(amountsOf(currency));

      // A plan with a checkout address has one buy button, which leads to that address in this currency.
      for (const offer of offers.filter(({ plan }) => plan !== 'year')) {
        const buy = page.getByRole('link', { name: buyLabel(offer) });
        await expect(buy).toHaveCount(1);
        await expect(buy).toHaveAttribute('href', checkoutOf(offer, currency));
      }
      // The other one says that it is not on sale yet.
      await expect(page.locator('[data-plan="year"]').getByRole('link')).toHaveCount(0);
      await expect(page.getByText(notOnSale).filter({ visible: true })).toHaveCount(1);

      // The links to the other currency's checkout cannot be reached with the keyboard either.
      const reachable = await page.locator(`a[data-currency="${other(currency)}"]`).evaluateAll((links) =>
        links.filter((link) => {
          (link as HTMLElement).focus();
          return document.activeElement === link;
        }).length,
      );
      expect(reachable).toBe(0);
    });

    test(`a tool states its starting price in ${currency}, on its page and where its free part ends`, async ({ page }) => {
      await reachUnlockPanel(page);
      const starting = [startingAmount(currency)];

      expect(await seen(priceBox(page))).toEqual(starting);
      expect(await heard(priceBox(page))).toEqual(starting);
      expect(await seen(unlockPanel(page))).toEqual(starting);
      expect(await heard(unlockPanel(page))).toEqual(starting);
      expect(await seen(main(page))).toEqual([...starting, ...starting]);
    });
  });
}

test.describe('in India', () => {
  test.use({ timezoneId: 'Asia/Kolkata' });

  test('no page ever draws a dollar price, not even before its scripts have arrived', async ({ page }) => {
    // Looks at the page as it stands at every frame, from before the first one is painted.
    await page.addInitScript(() => {
      const drawn = { USD: 0, INR: 0 };
      Object.assign(window, { drawn });
      const look = (): void => {
        for (const currency of ['USD', 'INR'] as const) {
          const parts = document.querySelectorAll(`main [data-currency="${currency}"]`);
          if ([...parts].some((part) => part.getClientRects().length > 0)) drawn[currency]++;
        }
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });
    const drawn = (): Promise<Record<Currency, number>> =>
      page.evaluate(() => (window as unknown as { drawn: Record<Currency, number> }).drawn);

    // Every script file waits, so whatever shows by then is the work of the page itself.
    let release = (): void => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/*.js', async (route) => {
      await released;
      await route.continue();
    });

    await page.goto('/pricing/', { waitUntil: 'commit' });
    await expect(page.locator('[data-plan="week"]').getByText(startingAmount('INR'))).toBeVisible();
    await expect.poll(async () => (await drawn()).INR).toBeGreaterThan(5);
    expect((await drawn()).USD).toBe(0);
    expect(await seen(main(page))).toEqual(amountsOf('INR'));

    release();
    await page.waitForLoadState('networkidle');
    expect((await drawn()).USD).toBe(0);
    expect(await seen(main(page))).toEqual(amountsOf('INR'));
  });

  test('the policy of the page allows the script that picks the currency', async ({ page }) => {
    // In the page the policy stands below that script, and a policy governs only what follows it. Sent
    // as a header the same policy governs the whole page, as it would on a host that sends it.
    const refused: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') refused.push(message.text());
    });
    await page.route('**/pricing/', async (route) => {
      const response = await route.fetch();
      const policy = /http-equiv="content-security-policy" content="([^"]+)"/.exec(await response.text())?.[1];
      if (policy === undefined) throw new Error('The page carries no policy');
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
    });

    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    expect(await page.locator('html').getAttribute('data-currency')).toBe('INR');
    expect(refused).toEqual([]);
  });

  test('a choice made on the pricing page reaches the tool it was opened from', async ({ page, context }) => {
    await reachUnlockPanel(page);
    expect(await seen(unlockPanel(page))).toEqual([startingAmount('INR')]);

    // The pricing page opens beside the tool, which keeps the visitor's file.
    const opening = context.waitForEvent('page');
    await unlockPanel(page).getByRole('link', { name: seePlans }).click();
    const pricing = await opening;
    await switchTo(pricing, 'USD').click();
    await expect.poll(() => seen(main(pricing))).toEqual(amountsOf('USD'));

    await expect.poll(() => seen(unlockPanel(page))).toEqual([startingAmount('USD')]);
    expect(await seen(priceBox(page))).toEqual([startingAmount('USD')]);
    await expect(page.getByRole('heading', { name: 'See the critical path' })).toBeVisible();
  });

  test('a page the browser had kept shows the choice made since', async ({ page }) => {
    await page.goto('/batch-replace/', { waitUntil: 'networkidle' });
    expect(await seen(priceBox(page))).toEqual([startingAmount('INR')]);

    // What a visitor who comes back with the Back button brings about, in a browser that keeps pages.
    await page.evaluate(() => {
      localStorage.setItem('odt.currency', 'USD');
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(await seen(priceBox(page))).toEqual([startingAmount('USD')]);
  });
});

test.describe('outside India', () => {
  test.use({ timezoneId: 'Europe/London' });

  test('the switch changes every price, keeps the focus, and is remembered', async ({ page }) => {
    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    await expect(page.getByRole('status').getByText(currencyWords.USD.shown)).toBeVisible();

    await switchTo(page, 'INR').focus();
    await page.keyboard.press('Enter');
    await expect(switchTo(page, 'USD')).toBeFocused();
    await expect(page.getByRole('status').getByText(currencyWords.INR.shown)).toBeVisible();
    expect(await seen(main(page))).toEqual(amountsOf('INR'));
    await expect(page.getByRole('link', { name: buyLabel(startingOffer) })).toHaveAttribute(
      'href',
      checkoutOf(startingOffer, 'INR'),
    );

    // It holds after a reload and on every other page, whatever the clock says.
    await page.reload();
    expect(await seen(main(page))).toEqual(amountsOf('INR'));
    await page.goto('/payslip-splitter/');
    expect(await seen(priceBox(page))).toEqual([startingAmount('INR')]);

    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    await switchTo(page, 'USD').click();
    expect(await seen(main(page))).toEqual(amountsOf('USD'));
    await page.reload();
    expect(await seen(main(page))).toEqual(amountsOf('USD'));
  });
});

test.describe('without scripts', () => {
  test.use({ timezoneId: 'Asia/Kolkata', javaScriptEnabled: false });

  test('prices are in dollars', async ({ page }) => {
    await page.goto('/pricing/');
    expect(await seen(main(page))).toEqual(amountsOf('USD'));
  });
});

test('no page shows a price twice over, in two currencies', async ({ page }) => {
  for (const route of routes) {
    await page.goto(route);
    const text = await main(page).innerText();
    const shown = currencies.filter((currency) => text.includes(startingAmount(currency)));
    expect(shown.length, route).toBeLessThanOrEqual(1);
  }
});
