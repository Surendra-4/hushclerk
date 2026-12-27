import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Locator, Page, Route } from '@playwright/test';
import { guides } from '../src/config/guides';
import { routes } from '../src/config/routes';
import {
  buyLabel,
  currencies,
  currencyWords,
  formatPrice,
  noRenewal,
  notOnSale,
  offers,
  singlePayment,
  startingOffer,
  suitedTo,
} from '../src/content/pricing';
import { inNewTab, planFacts, seePlans } from '../src/content/shared';
import type { Currency, Offer } from '../src/content/types';
import { plansNotOnSale } from '../src/ui/licence-words';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

const SCHEDULE = fileURLToPath(new URL('./fixtures/xer/synthetic.xer', import.meta.url));

/** What a twelfth of the year comes to, reckoned here from the amount alone: in cents, and in whole rupees. */
function yearPerMonth(currency: Currency): string {
  const amount = offers.find(({ plan }) => plan === 'year')?.prices[currency].amount ?? NaN;
  return currency === 'USD' ? `$${(amount / 12).toFixed(2)}` : `₹${Math.round(amount / 12)}`;
}

/** Every price on the pricing page, in the order it is read: the three plans, then the year by the month. */
const amountsOf = (currency: Currency): string[] => [
  ...offers.map(({ prices }) => formatPrice(prices[currency])),
  yearPerMonth(currency),
];
const startingAmount = (currency: Currency): string => formatPrice(startingOffer.prices[currency]);
/** Where build-for-tests.ts has the buy button of a plan lead. */
const checkoutOf = ({ plan }: Offer, currency: Currency): string =>
  `https://checkout.example/${plan}-${currency.toLowerCase()}`;
/** What build-for-tests.ts puts on sale: every plan in both currencies, except the year, in dollars only. */
const isOnSale = ({ plan }: Offer, currency: Currency): boolean => plan !== 'year' || currency === 'USD';
const other = (currency: Currency): Currency => (currency === 'USD' ? 'INR' : 'USD');

/** Every price in a text, in whichever currency. */
const pricesIn = (text: string): string[] => text.match(/[$₹]\d[\d,]*(?:\.\d+)?/g) ?? [];

/** The prices a visitor sees in `part` of the page, and the ones a screen reader is given there. */
const seen = async (part: Locator): Promise<string[]> => pricesIn(await part.innerText());
const heard = async (part: Locator): Promise<string[]> => pricesIn(await part.ariaSnapshot());

const main = (page: Page): Locator => page.locator('main');
const priceBox = (page: Page): Locator => page.locator('#pricing');
const unlockPanel = (page: Page): Locator => page.locator('.unlock');
const planCard = (page: Page, { plan }: Offer): Locator => page.locator(`[data-plan="${plan}"]`);
/** The buy button of a plan, or the words that stand in its place while the plan is not on sale. */
const buyPlace = (page: Page, offer: Offer): Locator => planCard(page, offer).locator('.plan-buy').filter({ visible: true });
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

interface Drawn {
  /** In how many frames main showed a price in each currency. */
  frames: Record<Currency, number>;
  /** The currencies it showed, in turn: one entry for a page that never changed. */
  order: Currency[];
}

/** Looks at the page as it stands at every frame, from before the first one is painted. */
async function watchFrames(page: Page): Promise<() => Promise<Drawn>> {
  await page.addInitScript(() => {
    const drawn: Drawn = { frames: { USD: 0, INR: 0 }, order: [] };
    Object.assign(window, { drawn });
    const look = (): void => {
      for (const currency of ['USD', 'INR'] as const) {
        const parts = document.querySelectorAll(`main [data-currency="${currency}"]`);
        if (![...parts].some((part) => part.getClientRects().length > 0)) continue;
        drawn.frames[currency]++;
        if (drawn.order.at(-1) !== currency) drawn.order.push(currency);
      }
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  return () => page.evaluate(() => (window as unknown as { drawn: Drawn }).drawn);
}

/**
 * Has the next pages note when their request for the country is over, whatever came of it. The function
 * returned waits for that, and for what the page then did. A quiet network does not tell as much: on a
 * busy machine the page may not have asked yet.
 */
async function watchAnswer(page: Page): Promise<() => Promise<void>> {
  await page.addInitScript(() => {
    const ask = window.fetch;
    window.fetch = async (...request: Parameters<typeof fetch>) => {
      try {
        return await ask(...request);
      } finally {
        // The page acts on the answer at once, and so before a task that is only now put in line.
        if (request[0] === '/country.txt') setTimeout(() => Object.assign(window, { answered: true }));
      }
    };
  });
  return () => expect.poll(() => page.evaluate(() => 'answered' in window)).toBe(true);
}

/** How many times the test's pages have asked for the country. */
const timesAsked = (requests: readonly string[]): number =>
  requests.filter((url) => url.endsWith('/country.txt')).length;

/** Loads a page whose scripts are held back, and fails if any frame of it shows a price in the other currency. */
async function expectOnlyDraws(page: Page, currency: Currency, path: string, prices: readonly string[]): Promise<void> {
  const drawn = await watchFrames(page);
  const answered = await watchAnswer(page);

  // Every script file waits, so whatever shows by then is the work of the page itself.
  let release = (): void => {};
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/*.js', async (route) => {
    await released;
    await route.continue();
  });

  await page.goto(path, { waitUntil: 'commit' });
  // Whole, or the $7 of the shortest plan would be found in the $79 of the longest too.
  await expect(main(page).getByText(startingAmount(currency), { exact: true })).toBeVisible();
  await expect.poll(async () => (await drawn()).frames[currency]).toBeGreaterThan(5);
  expect((await drawn()).frames[other(currency)]).toBe(0);
  expect(await seen(main(page))).toEqual(prices);

  release();
  await page.waitForLoadState('networkidle');
  await answered();
  // A change would show in the frames that follow the answer.
  const before = (await drawn()).frames[currency];
  await expect.poll(async () => (await drawn()).frames[currency]).toBeGreaterThan(before + 5);
  expect((await drawn()).frames[other(currency)]).toBe(0);
  expect(await seen(main(page))).toEqual(prices);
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

      for (const offer of offers) {
        const card = planCard(page, offer);
        // What a buyer must know before paying stands in the card, around the button.
        const terms = card.locator('.plan-payment, .plan-renewal').filter({ visible: true });
        expect((await terms.allInnerTexts()).join(' ')).toBe(`${singlePayment(offer)} ${noRenewal}`);
        await expect(card.getByText(noRenewal, { exact: true })).toBeVisible();

        // A plan with a checkout address in this currency has one buy button, which leads there. One
        // without says that it is not on sale yet, whatever the other currency has.
        const onSale = isOnSale(offer, currency);
        const buy = card.getByRole('link');
        await expect(buy).toHaveCount(onSale ? 1 : 0);
        if (onSale) {
          await expect(buy).toHaveAccessibleName(buyLabel(offer));
          await expect(buy).toHaveAttribute('href', checkoutOf(offer, currency));
          await expect(buy).toHaveAttribute('rel', 'noreferrer');
        }
        await expect(card.getByText(notOnSale).filter({ visible: true })).toHaveCount(onSale ? 0 : 1);
      }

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
      await expect(priceBox(page)).toContainText(planFacts);
      expect(await seen(unlockPanel(page))).toEqual(starting);
      expect(await heard(unlockPanel(page))).toEqual(starting);
      expect(await seen(main(page))).toEqual([...starting, ...starting]);
    });
  });
}

test.describe('in India', () => {
  test.use({ timezoneId: 'Asia/Kolkata' });

  for (const [path, prices] of [
    ['/pricing/', amountsOf('INR')],
    ['/batch-replace/', [startingAmount('INR')]],
  ] as const) {
    test(`${path} never draws a dollar price, not even before its scripts have arrived`, async ({ page }) => {
      await expectOnlyDraws(page, 'INR', path, prices);
    });
  }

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

  test('a page that nothing has marked sells in dollars, prices and buttons alike', async ({ page }) => {
    // The same policy without the hash of the script that marks the page, so that the browser refuses it.
    await page.route('**/pricing/', async (route) => {
      const response = await route.fetch();
      const html = await response.text();
      const policy = /http-equiv="content-security-policy" content="([^"]+)"/.exec(html)?.[1];
      const script = /<script>(.*?)<\/script>/s.exec(html)?.[1];
      if (policy === undefined || script === undefined) throw new Error('The page carries no policy or no script');
      const hash = `'sha256-${createHash('sha256').update(script).digest('base64')}'`;
      expect(policy).toContain(hash);
      await route.fulfill({
        response,
        headers: { ...response.headers(), 'content-security-policy': policy.replace(hash, '') },
      });
    });

    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    expect(await page.locator('html').getAttribute('data-currency')).toBeNull();
    expect(await seen(main(page))).toEqual(amountsOf('USD'));
    for (const offer of offers) {
      await expect(buyPlace(page, offer)).toHaveAttribute('href', checkoutOf(offer, 'USD'));
    }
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

  test('a page the browser had kept shows the choice made since', async ({ page, requests }) => {
    const answered = await watchAnswer(page);
    await page.goto('/batch-replace/', { waitUntil: 'networkidle' });
    await answered();
    expect(await seen(priceBox(page))).toEqual([startingAmount('INR')]);

    // What a visitor who comes back with the Back button brings about, in a browser that keeps pages.
    await page.evaluate(() => {
      localStorage.setItem('odt.currency', 'USD');
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
    expect(await seen(priceBox(page))).toEqual([startingAmount('USD')]);
    // It goes by what the browser keeps, and does not ask the host again: a second request would show by now.
    await page.waitForTimeout(1000);
    expect(timesAsked(requests)).toBe(1);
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

/** What the browser keeps of the country the host named. */
const keptCountry = (page: Page): Promise<string | null> => page.evaluate(() => localStorage.getItem('odt.country'));

/** Has the host name `country` in answer to every page, as Vercel does. */
async function nameCountry(page: Page, country: string): Promise<void> {
  await page.unroute('**/country.txt');
  await page.route('**/country.txt', (route) => route.fulfill({ headers: { 'X-Country': country } }));
}

/** Leaves the page's request for the country without an answer, and hands it over once it is made. */
async function holdCountry(page: Page): Promise<{ asked: Promise<Route> }> {
  let hand = (_route: Route): void => {};
  const asked = new Promise<Route>((resolve) => {
    hand = resolve;
  });
  await page.route('**/country.txt', (route) => hand(route));
  return { asked };
}

for (const [timezoneId, first, country, then] of [
  ['Asia/Kolkata', 'INR', 'US', 'USD'],
  ['Europe/London', 'USD', 'IN', 'INR'],
] as const) {
  test.describe(`where the host says ${country}, on a device set to ${timezoneId}`, () => {
    test.use({ timezoneId });

    for (const [path, pricesOf] of [
      ['/pricing/', amountsOf],
      ['/batch-replace/', (currency: Currency) => [startingAmount(currency)]],
    ] as const) {
      test(`${path} changes to ${then} once on the first visit, and starts in it on the next`, async ({ page, requests }) => {
        const drawn = await watchFrames(page);
        // The answer waits until the page has been shown for a while: nothing on the page waits for it.
        const { asked } = await holdCountry(page);
        await page.goto(path, { waitUntil: 'commit' });
        const route = await asked;
        await expect.poll(async () => (await drawn()).frames[first]).toBeGreaterThan(5);
        expect(await seen(main(page))).toEqual(pricesOf(first));

        expect(route.request().method()).toBe('HEAD');
        await route.fulfill({ headers: { 'X-Country': country } });
        await expect.poll(() => seen(main(page))).toEqual(pricesOf(then));
        expect(await heard(main(page))).toEqual(pricesOf(then));
        // The watcher sees the change in the next frame, which may be later than this.
        await expect.poll(async () => (await drawn()).order).toEqual([first, then]);
        expect(await keptCountry(page)).toBe(country);

        // The switch and the marks for a reader view have followed.
        const stale = `main [data-currency="${first}"]:not([hidden], astro-island *)`;
        expect(await page.evaluate((selector) => document.querySelectorAll(selector).length, stale)).toBe(0);
        if (path === '/pricing/') {
          await expect(page.getByRole('status').getByText(currencyWords[then].shown)).toBeVisible();
          await expect(switchTo(page, first)).toBeVisible();
        }

        // Once and no more: a second change, or a second request, would show by now.
        await page.waitForTimeout(1000);
        expect((await drawn()).order).toEqual([first, then]);
        expect(timesAsked(requests)).toBe(1);

        await nameCountry(page, country);
        await expectOnlyDraws(page, then, path, pricesOf(then));
      });
    }

    test('a choice made with the switch holds, whatever the host says before or after', async ({ page }) => {
      const { asked } = await holdCountry(page);
      await page.goto('/pricing/', { waitUntil: 'commit' });
      const route = await asked;
      // To the other currency and back: the visitor wants the one that the country would change.
      await switchTo(page, then).click();
      await switchTo(page, first).click();
      await route.fulfill({ headers: { 'X-Country': country } });
      await expect.poll(() => keptCountry(page)).toBe(country);
      expect(await seen(main(page))).toEqual(amountsOf(first));

      await nameCountry(page, country);
      await expectOnlyDraws(page, first, '/pricing/', amountsOf(first));
    });
  });
}

for (const [timezoneId, currency] of [
  ['Asia/Kolkata', 'INR'],
  ['Europe/London', 'USD'],
] as const) {
  test.describe(`where the host names no country, on a device set to ${timezoneId}`, () => {
    test.use({ timezoneId });

    for (const country of [undefined, 'in', 'INDIA', '<script>']) {
      test(`the pricing page goes by the device (${country ?? 'no header'})`, async ({ page, requests }) => {
        // Without a header of its own the answer is that of the test server, which knows no country.
        if (country !== undefined) await nameCountry(page, country);
        const answered = await watchAnswer(page);
        await page.goto('/pricing/');
        await answered();
        await expect.poll(() => timesAsked(requests)).toBe(1);
        expect(await seen(main(page))).toEqual(amountsOf(currency));
        expect(await keptCountry(page)).toBeNull();
      });
    }

    test('a request for the country that fails changes nothing and breaks nothing', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => {
        // The browser itself notes a request that failed, and no page can keep it from doing so.
        const ofTheBrowser = /Failed to load resource|country\.txt/.test(message.text());
        if (message.type() === 'error' && !ofTheBrowser) errors.push(message.text());
      });
      await page.route('**/country.txt', (route) => route.abort());
      const answered = await watchAnswer(page);
      await page.goto('/pricing/');
      await answered();
      expect(await seen(main(page))).toEqual(amountsOf(currency));
      expect(await keptCountry(page)).toBeNull();

      await switchTo(page, other(currency)).click();
      expect(await seen(main(page))).toEqual(amountsOf(other(currency)));
      expect(errors).toEqual([]);
    });
  });
}

test.describe('the pricing page on a laptop', () => {
  test.use({ viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Kolkata' });

  test('shows all three plans, their terms and their buttons before any scrolling', async ({ page }) => {
    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    for (const currency of ['INR', 'USD'] as const) {
      if (currency === 'USD') await switchTo(page, 'USD').click();
      const heights = new Set<number>();
      const lines = new Set<number>();
      for (const offer of offers) {
        const card = planCard(page, offer);
        await expect(card.getByText(formatPrice(offer.prices[currency]), { exact: true })).toBeInViewport({ ratio: 1 });
        await expect(card.getByText(suitedTo[offer.plan])).toBeInViewport({ ratio: 1 });
        await expect(card.getByText(singlePayment(offer))).toBeInViewport({ ratio: 1 });
        await expect(card.getByText(noRenewal)).toBeInViewport({ ratio: 1 });
        await expect(buyPlace(page, offer)).toHaveCount(1);
        await expect(buyPlace(page, offer)).toBeInViewport({ ratio: 1 });
        heights.add(Math.round((await buyPlace(page, offer).boundingBox())?.y ?? NaN));
        lines.add(Math.round((await card.locator('.plan-suits').boundingBox())?.height ?? NaN));
      }
      // The buttons stand level, and no card has a line more than the others above its own.
      expect(heights.size).toBe(1);
      expect(lines.size).toBe(1);
    }
  });

  test('keeps the two quiet cards equally wide, no word alone on a last line, and room for every amount, down to a tablet', async ({ page }) => {
    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    for (const currency of ['INR', 'USD'] as const) {
      if (currency === 'USD') await switchTo(page, 'USD').click();
      for (const width of [768, 800, 900, 991, 992, 1023, 1024, 1100, 1280, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        const cards = await page.locator('[data-plan]').evaluateAll((found) =>
          found.map((card) => {
            // Where each word under the amount stands, to tell how many share the last line.
            const bottoms: number[] = [];
            const words = document.createTreeWalker(card.querySelector('.plan-words') ?? card, NodeFilter.SHOW_TEXT);
            for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
              for (const { 0: word, index } of (node.textContent ?? '').matchAll(/[\p{L}\p{N}$₹.,]+/gu)) {
                const range = document.createRange();
                range.setStart(node, index);
                range.setEnd(node, index + word.length);
                const box = range.getClientRects()[0];
                if (box !== undefined && /[\p{L}\p{N}]/u.test(word)) bottoms.push(box.bottom);
              }
            }
            const amount = document.createRange();
            for (const part of card.querySelectorAll('.plan-amount')) {
              if (part.getClientRects().length > 0) amount.selectNodeContents(part);
            }
            const { paddingLeft, paddingRight } = getComputedStyle(card);
            return {
              width: card.getBoundingClientRect().width,
              lastLine: bottoms.filter((bottom) => Math.max(...bottoms) - bottom < 8).length,
              spare:
                card.clientWidth -
                parseFloat(paddingLeft) -
                parseFloat(paddingRight) -
                amount.getBoundingClientRect().width,
            };
          }),
        );
        const at = `${currency} at ${width}`;
        const [week, month, year] = cards.map((card) => card.width);
        expect(week, at).toBeCloseTo(month ?? NaN, 0);
        expect(year, at).toBeGreaterThan(month ?? NaN);
        expect(Math.min(...cards.map(({ lastLine }) => lastLine)), at).toBeGreaterThan(1);
        expect(Math.min(...cards.map(({ spare }) => spare)), at).toBeGreaterThan(8);
      }
    }
  });

  test('tells a visitor who has a plan until when it runs, where the others read what is free', async ({ page }) => {
    const free = 'Every tool opens your files and shows you the result free';
    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    await expect(page.locator('.free-line')).toContainText(free);

    const key = await mintTestLicence(['all'], 'month');
    await page.evaluate((stored) => localStorage.setItem('odt.license', stored), key);
    await page.reload();
    await expect(page.locator('.free-line')).toContainText(/^\s*Your one-month plan for every tool is active until /);
    await expect(page.locator('.free-line')).not.toContainText(free);
  });
});

test.describe('the pricing page on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Kolkata' });

  test('stacks the plans in the order they are read, and never scrolls sideways down to the narrowest', async ({ page }) => {
    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    const cards = await page.locator('[data-plan]').evaluateAll((found) =>
      found.map((card) => ({ plan: card.getAttribute('data-plan'), top: card.getBoundingClientRect().top })),
    );
    expect(cards.map(({ plan }) => plan)).toEqual(offers.map(({ plan }) => plan));
    expect(cards.toSorted((a, b) => a.top - b.top)).toEqual(cards);

    for (const currency of ['INR', 'USD'] as const) {
      await page.setViewportSize({ width: 390, height: 844 });
      if (currency === 'USD') await switchTo(page, 'USD').click();
      // The first screen reaches as far as the length and the amount of the last plan, the dominant one.
      await page.evaluate(() => scrollTo(0, 0));
      for (const offer of offers) {
        const card = planCard(page, offer);
        await expect(card.getByRole('heading')).toBeInViewport({ ratio: 1 });
        await expect(card.getByText(formatPrice(offer.prices[currency]), { exact: true })).toBeInViewport({ ratio: 1 });
      }

      await page.setViewportSize({ width: 320, height: 640 });
      // The sentence that names the currency and the button beside it share one line.
      const line = await page.locator('.currency-line').boundingBox();
      expect(line?.height, currency).toBeLessThan(40);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, currency).toBe(0);
    }
  });
});

// A browser's reader view takes the page as its scripts have left it, and drops its stylesheets.
for (const [timezoneId, currency] of [
  ['Asia/Kolkata', 'INR'],
  ['Europe/London', 'USD'],
] as const) {
  test.describe(`without stylesheets, on a device set to ${timezoneId}`, () => {
    test.use({ timezoneId });

    test('the pricing page still shows one currency, and the switch still changes it', async ({ page }) => {
      await page.goto('/pricing/', { waitUntil: 'networkidle' });
      await page.evaluate(() => {
        for (const sheet of document.querySelectorAll('link[rel="stylesheet"], style')) sheet.remove();
      });
      expect(await seen(main(page))).toEqual(amountsOf(currency));

      await switchTo(page, other(currency)).click();
      expect(await seen(main(page))).toEqual(amountsOf(other(currency)));
    });
  });
}

test('a tool page opens the plans and the place for a key beside itself, and says so', async ({ page, context }) => {
  await page.goto('/batch-replace/', { waitUntil: 'networkidle' });
  for (const [name, address] of [
    [seePlans, '/pricing/'],
    ['Enter a licence key', '/pricing/#licence'],
  ] as const) {
    const opening = context.waitForEvent('page');
    await priceBox(page).getByRole('link', { name: `${name} ${inNewTab}`, exact: true }).click();
    const opened = await opening;
    await expect(opened).toHaveURL(address);
    expect(await opened.evaluate(() => window.opener)).toBeNull();
    await expect(page).toHaveURL('/batch-replace/');
  }
});

test('the word provisional stands once beside the prices of a page, and nowhere without prices', async ({ page }) => {
  const saying = (part: Locator): Locator => part.getByText(/provisional/i).filter({ visible: true });
  for (const route of routes) {
    await page.goto(route);
    const prices = route === '/pricing/' ? page.locator('.currency-line') : priceBox(page);
    const isGuide = guides.some(({ path }) => path === route);
    const unpriced = ['/', '/privacy/', '/about/', '/terms/'].includes(route);
    const expected = unpriced || isGuide ? 0 : 1;
    await expect(saying(main(page)), route).toHaveCount(expected);
    await expect(saying(prices), route).toHaveCount(expected);
    // A guide says what needs a plan, and shows no price. While none can be bought it says that too, which it
    // must not here, where plans sell in both currencies. When it does is tested in src/ui/plans-on-sale.test.ts.
    if (isGuide) {
      expect(await seen(main(page)), route).toEqual([]);
      await expect(main(page).getByText(plansNotOnSale), route).toHaveCount(0);
    }
  }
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
