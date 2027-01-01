import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import { request } from 'node:http';
import { HOSTILE, LONG_PATH } from '../tests/fixtures/fake-metrics.js';

const REPO = 'Surendra-4/hushclerk';
const WIDTHS = { wide: { width: 1440, height: 900 }, phone: { width: 390, height: 844 }, narrow: { width: 360, height: 780 } };
const SHOTS = process.env.ADMIN_SHOTS;
/** The moment the tests are at, which playwright.config.ts gives the stand-in too: each page's clock starts there. */
const standInNow = () => Date.now() + Number(process.env.ADMIN_CLOCK_OFFSET ?? 0);

const run = (id: number, name: string, conclusion: string, more: Record<string, unknown> = {}) => ({
  workflow_id: id,
  name,
  status: 'completed',
  conclusion,
  head_branch: 'main',
  head_repository: { full_name: REPO },
  updated_at: new Date(standInNow() - id * 3_600_000).toISOString(),
  html_url: `https://github.com/${REPO}/actions/runs/${id}`,
  ...more,
});
const GITHUB = {
  runs: {
    workflow_runs: [
      run(1, 'CI', 'success'),
      run(2, 'Live site', 'success'),
      run(3, 'Secrets', 'success'),
      run(4, 'Lighthouse', 'failure'),
      run(5, 'Weekly', 'success', { head_branch: 'ci-weekly-try' }),
    ],
  },
  issues: [{ number: 12, title: 'Lighthouse: the check fails', html_url: `https://github.com/${REPO}/issues/12` }],
};

/** What went on while a page was open. GitHub never gets a request: the test answers in its place. */
interface Watch {
  problems: string[];
  outside: string[];
  asked: string[];
  github: string[];
  dialogs: string[];
  /** Whether a picture is being taken, which does something to the page that its policy refuses. */
  picturing: boolean;
  /** The state the local server's functions are in from now on: see scripts/dev-server.mjs. */
  scenario: string;
  /** What GitHub answers from now on. */
  answer: (route: import('@playwright/test').Route) => Promise<void>;
}

const watches = new WeakMap<Page, Watch>();

const test = base.extend<{ watch: Watch }>({
  watch: async ({ page }, use) => {
    const watch: Watch = {
      problems: [],
      outside: [],
      asked: [],
      github: [],
      dialogs: [],
      picturing: false,
      scenario: 'quiet',
      answer: (route) =>
        route.fulfill({
          json: route.request().url().includes('/actions/runs') ? GITHUB.runs : GITHUB.issues,
          headers: { 'Access-Control-Allow-Origin': '*' },
        }),
    };
    // How many questions to the page's own functions have no answer yet, for a test that moves the clock.
    await page.addInitScript(() => {
      const real = window.fetch;
      const counts = window as unknown as { onItsWay: number };
      counts.onItsWay = 0;
      window.fetch = (input, init) => {
        if (!String(input).startsWith('/api/')) return real(input, init);
        counts.onItsWay += 1;
        return real(input, init).finally(() => (counts.onItsWay -= 1));
      };
    });
    // The page is at the same moment as the stand-in; its clock then runs on, or a test moves it.
    await page.clock.install({ time: standInNow() });
    page.on('pageerror', (error) => watch.problems.push(error.message));
    page.on('console', (message) => {
      // A function that answers with an error is noted by the browser too; the tests of those states expect it.
      if (message.type() !== 'error' || message.text().startsWith('Failed to load resource')) return;
      // To a WebKit page, Playwright adds an empty style sheet as it takes a picture, and the policy refuses it.
      if (watch.picturing && message.text().startsWith('Refused to apply a stylesheet')) return;
      watch.problems.push(message.text());
    });
    page.on('dialog', (dialog) => {
      watch.dialogs.push(dialog.message());
      void dialog.dismiss();
    });
    page.on('request', (request) => {
      const url = new URL(request.url());
      if (url.hostname !== '127.0.0.1' && url.hostname !== 'api.github.com') watch.outside.push(url.href);
      if (url.pathname.startsWith('/api/')) watch.asked.push(url.pathname + url.search);
    });
    // On the requests to the page's own functions alone: on one to GitHub, a browser would ask GitHub first whether
    // it may send a header like that.
    // With functions of the test's own, so that a wait one test was told of does not hold up the next.
    const run = `${test.info().testId}-${test.info().retry}`;
    await page.route('**/api/**', (route) => route.continue({ headers: { ...route.request().headers(), 'x-scenario': watch.scenario, 'x-run': run } }));
    await page.route('https://api.github.com/**', (route) => {
      watch.github.push(route.request().url());
      return watch.answer(route);
    });
    watches.set(page, watch);
    await use(watch);
    expect(watch.problems, 'errors in the page, those of its Content-Security-Policy among them').toEqual([]);
    expect(watch.outside, 'requests to anywhere but the page’s own address and GitHub').toEqual([]);
    expect(watch.dialogs).toEqual([]);
  },
});

/** Opens the page in one of the states of scripts/dev-server.mjs and waits until it has filled. */
async function open(page: Page, watch: Watch, scenario: string, width: keyof typeof WIDTHS = 'wide') {
  await page.setViewportSize(WIDTHS[width]);
  watch.scenario = scenario;
  await page.goto('/');
  await expect(page.locator('#mode')).not.toHaveText('Loading');
  await expect(page.locator('[data-stamp="health"]')).not.toHaveText('Loading');
  await expect(page.locator('[data-stamp="github"]')).toHaveText(/^(As of|Not answered)/);
}

const tile = (page: Page, name: string) => page.locator(`[data-tile="${name}"]`);

/** Nothing sticks out of the window to the side. */
async function fits(page: Page) {
  const [scrolls, shows] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]);
  expect(scrolls).toBeLessThanOrEqual(shows);
}

/** Takes a picture, where pictures are wanted, without counting what the taking of it does to the page. */
async function taking(page: Page, take: (path: (name: string) => string) => Promise<unknown>) {
  if (!SHOTS) return;
  const watch = watches.get(page)!;
  watch.picturing = true;
  await take((name) => `${SHOTS}/${name}-${test.info().project.name}.png`);
  // What the browser says of it is in before the page answers again.
  await page.evaluate(() => 0);
  watch.picturing = false;
}

const picture = (page: Page, name: string) => taking(page, (path) => page.screenshot({ path: path(name), fullPage: true }));

/** The chart's panel alone, as it looks with something pointed at or folded out. */
const pictureOfChart = (page: Page, name: string) =>
  taking(page, (path) => page.locator('section[aria-labelledby="traffic-title"]').screenshot({ path: path(name) }));

test('live figures: what was counted, in every part of the page', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  await expect(page.locator('#mode')).toHaveText('Live');
  await expect(page.locator('#setup')).toBeHidden();
  await expect(page.locator('#problem')).toBeHidden();

  await expect(tile(page, 'live')).toContainText('Live now');
  await expect(tile(page, 'live').locator('.value')).toHaveText('1 visitor');
  await expect(tile(page, 'today').locator('.value')).toHaveText('3 visitors');
  await expect(tile(page, 'today').locator('.change')).toContainText('than yesterday by this time');
  await expect(tile(page, 'week').locator('.value')).toHaveText('9 visitors');
  await expect(tile(page, 'week').locator('.views')).toHaveText('14 page views');
  await expect(tile(page, 'week').locator('.change')).toHaveText('9 more than the 7 days before');
  await expect(tile(page, 'month').locator('.change')).toHaveText('No earlier figures: the host hands out 31 days');

  await expect(page.locator('#chart path.visitors')).not.toHaveCount(0);
  await expect(page.locator('#chart-note')).toHaveText('Days are days in Asia/Kolkata.');
  await expect(page.locator('#chart-table tbody tr')).toHaveCount(30);

  await expect(page.locator('#pages-tools')).toContainText('Batch Replace');
  await expect(page.locator('#pages-tools')).toContainText('/batch-replace');
  await expect(page.locator('#pages-guides')).toContainText('No page views of a guide in the last 30 days.');
  await expect(page.locator('#pages-other')).toContainText('/pricing');
  await expect(page.locator('#referrers')).toContainText('Direct (no referring site)');
  await expect(page.locator('#campaigns')).toBeHidden();
  await expect(page.locator('#campaigns-note')).toContainText('Campaign tags are not recorded');
  await expect(page.locator('#india')).toHaveText('4 visitors (44%), 5 page views');
  await expect(page.locator('#elsewhere')).toHaveText('5 visitors (56%), 9 page views');
  await expect(page.locator('#countries tbody tr th')).toHaveText(['India', 'United Kingdom', 'United Arab Emirates', 'Germany', 'United States']);
  await expect(page.locator('#devices tbody tr th')).toHaveText(['Desktop', 'Mobile']);
  await expect(page.locator('#browsers')).toContainText('Chrome Mobile');
  await expect(page.locator('#systems')).toContainText('GNU/Linux');

  await expect(page.getByText('The site has no sign-up, so there are no names or email addresses to show. Visitors are counted, not identified.')).toBeVisible();
  await expect(page.getByText('Plans are not on sale yet.')).toBeVisible();

  await expect(page.locator('#health-summary')).toHaveText('All 13 addresses answer as they should.');
  await expect(page.locator('#addresses tbody tr')).toHaveCount(13);
  await expect(page.locator('#checks tbody tr th')).toHaveText(['Lighthouse', 'CI', 'Live site', 'Secrets', 'Weeklyci-weekly-try']);
  // A run that is not on main says which branch it was, under its name.
  await expect(page.locator('#checks tbody tr', { hasText: 'Weekly' }).locator('.path')).toHaveText('ci-weekly-try');
  await expect(page.locator('#checks tbody tr', { hasText: 'Secrets' }).locator('.path')).toHaveCount(0);
  await expect(page.locator('#alerts')).toHaveText('#12 Lighthouse: the check fails');
  expect(watch.github).toHaveLength(2);
});

test('a snapshot says when it was taken and what makes the figures live', async ({ page, watch }) => {
  await open(page, watch, 'snapshot');
  await expect(page.locator('#mode')).toHaveText('Snapshot');
  const notice = page.locator('#setup');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText(/They were taken on \d{1,2} \w+ \d{4} at \d\d:\d\d \(Asia\/Kolkata\)\. Live figures need an access token that only you can make:/);
  await expect(notice.locator('li')).toHaveText([
    'Open https://vercel.com/account/tokens and create a token named “hushclerk-admin”. Under Scope choose “Surendra’s projects” (not “Full Account”), and then “All Projects”.',
    'Open the project hushclerk-admin on Vercel, Settings, Environment Variables, add VERCEL_STATS_TOKEN for Production as a Sensitive value.',
    'Redeploy the project (Deployments, the latest, Redeploy).',
  ]);
  await expect(notice).toContainText('Until then the figures are as they were when the page was last published.');
  await expect(tile(page, 'live')).toContainText('Half hour before');
  await expect(tile(page, 'today')).toContainText('That day');
  await expect(tile(page, 'week').locator('.value')).toHaveText('9 visitors');
  await expect(page.locator('[data-stamp="headline"]')).toContainText('Figures of');
});

test('a site that nobody has been to shows noughts and says so', async ({ page, watch }) => {
  await open(page, watch, 'empty');
  for (const name of ['live', 'today', 'week', 'month']) await expect(tile(page, name).locator('.value')).toHaveText('0 visitors');
  await expect(page.locator('#chart')).toContainText('No page views in this period.');
  await expect(page.locator('#chart path')).toHaveCount(0);
  await expect(page.locator('#chart-table tbody tr')).toHaveCount(30);
  await expect(page.locator('#pages-tools')).toContainText('No page views of a tool in the last 30 days.');
  await expect(page.locator('#referrers')).toContainText('No page views in the last 30 days.');
  await expect(page.locator('#india')).toHaveText('0 visitors (0%), 0 page views');
  await expect(tile(page, 'week').locator('.change')).toHaveText('As many as the 7 days before');
});

test('a lot of traffic: many countries, long addresses and campaigns stay in their places', async ({ page, watch }) => {
  await open(page, watch, 'busy', 'phone');
  await expect(page.locator('#countries tbody tr')).toHaveCount(12);
  await expect(page.locator('#more-countries summary')).toHaveText('11 more countries');
  await page.locator('#more-countries summary').click();
  await expect(page.locator('#more-countries tbody tr')).toHaveCount(11);
  await expect(page.locator('#pages-other')).toContainText(LONG_PATH);
  await expect(page.locator('#campaigns')).toContainText('newsletter');
  await expect(page.locator('#campaigns-note')).toBeHidden();
  await fits(page);
  for (const range of ['24 hours', 'Last hour']) {
    await page.getByRole('button', { name: range }).click();
    await expect(page.locator('#chart path.visitors')).not.toHaveCount(0);
    await fits(page);
    await pictureOfChart(page, `chart-${range.replace(' ', '-')}-390`);
  }
});

test('text that strangers’ browsers wrote stays text', async ({ page, watch }) => {
  await open(page, watch, 'hostile');
  await expect(page.locator('#pages-other')).toContainText(HOSTILE.path);
  await expect(page.locator('#referrers')).toContainText(HOSTILE.referrer);
  await expect(page.locator('#campaigns')).toContainText(HOSTILE.campaign);
  await expect(page.locator('#browsers')).toContainText(HOSTILE.browser);
  await expect(page.locator('#systems')).toContainText(HOSTILE.system);
  await expect(page.locator('#devices')).toContainText(HOSTILE.device.slice(1));
  await expect(page.locator('#countries')).toContainText(HOSTILE.country);
  // Nothing of it became an element, and no handler ran (the watch fails the test on a dialog).
  await expect(page.locator('main :is(img, script, iframe, b, u, object, embed, [onerror], [onload], [onmouseover])')).toHaveCount(0);
  await expect(page.locator('a[href^="javascript:" i]')).toHaveCount(0);
  await expect(page.locator('script')).toHaveCount(1);
});

const ONE_PROJECT =
  'Vercel refused the access token. The token is valid but Vercel does not let it read these figures. A token made for one project is refused: it has to be made with the scope “Surendra’s projects” and then “All Projects”.';

test.describe('live figures that do not come leave the snapshot on the page, with the reason', () => {
  for (const [scenario, reason] of [
    ['one-project', ONE_PROJECT],
    ['unknown-token', 'Vercel refused the access token. Vercel does not know this token (it was mistyped, deleted or has expired).'],
    ['failing', 'Vercel did not accept the question.'],
    ['rate-limited', 'Vercel is not answering more questions for now.'],
  ]) {
    test(scenario, async ({ page, watch }) => {
      await open(page, watch, scenario);
      await expect(page.locator('#mode')).toHaveText('Snapshot');
      const notice = page.locator('#not-live');
      await expect(notice).toBeVisible();
      await expect(notice.getByRole('heading')).toHaveText('Live figures did not come');
      await expect(page.locator('#not-live-text')).toHaveText(
        new RegExp(`^${reason.replace(/[().]/g, '\\$&')} These are the figures of \\d{1,2} \\w+ \\d{4} at \\d\\d:\\d\\d \\(Asia/Kolkata\\)\\.$`),
      );
      await expect(page.locator('#setup')).toBeHidden();
      await expect(page.locator('#problem')).toBeHidden();
      await expect(tile(page, 'today')).toContainText('That day');
      await expect(tile(page, 'week').locator('.value')).toHaveText('9 visitors');
      await expect(page.locator('#pages-tools')).toContainText('Batch Replace');
      await expect(page.locator('[data-stamp="pages"]')).toContainText('Figures of');
    });
  }
});

/** Somebody moves the pointer, so that the page knows that it is being looked at. */
let moves = 0;
const sign = (page: Page) => page.mouse.move(5 + (moves++ % 50), 5);

/** Moves the page's clock on a minute at a time with somebody there, and lets each answer come in. */
async function minutes(page: Page, n: number) {
  for (let i = 0; i < n; i++) {
    await sign(page);
    // A few seconds at a time, and what was asked is answered before the clock goes further: the page gives up on an
    // answer after 45 seconds by its own clock, which a test can run past while the answer is still on its way.
    for (let left = 61_000; left > 0; left -= 5_000) {
      await page.clock.runFor(Math.min(left, 5_000));
      await expect.poll(() => page.evaluate(() => (window as unknown as { onItsWay: number }).onItsWay)).toBe(0);
    }
    await page.waitForTimeout(400);
  }
}

/**
 * Stops the page's clock, so that from here on it moves only as far as the test moves it.
 */
const holdClock = async (page: Page) => page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));

/** Tells the page that its tab is out of sight, or in sight again. */
const seen = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((now) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

/**
 * Holds back every answer for the figures from here on, until the function that comes back is called. It can also
 * have them fail, or not reach the server at all, as when the computer is offline.
 */
async function holdFigures(page: Page) {
  let release!: () => void;
  let gate = new Promise<void>((resolve) => (release = resolve));
  let failing = false;
  let cut = false;
  await page.route('**/api/stats*', async (route) => {
    await gate;
    if (cut) return route.abort('internetdisconnected');
    if (failing) return route.fulfill({ status: 500, body: '' });
    await route.fallback();
  });
  return {
    release: () => release(),
    hold: () => void (gate = new Promise<void>((resolve) => (release = resolve))),
    fail: (on: boolean) => void (failing = on),
    offline: (on: boolean) => void (cut = on),
  };
}

const count = (watch: Watch) => ({
  whole: watch.asked.filter((url) => /\/api\/stats\?tz=[^&]+$/.test(url)).length,
  live: watch.asked.filter((url) => url.includes('part=live')).length,
  health: watch.asked.filter((url) => url === '/api/health').length,
  github: watch.github.length,
});

test('turns live by itself when an answer comes', async ({ page, watch }) => {
  await open(page, watch, 'one-project');
  await expect(page.locator('#not-live')).toBeVisible();
  watch.scenario = 'quiet';
  // A refused token is asked about again after ten minutes, not before.
  await minutes(page, 9);
  expect([count(watch).whole, count(watch).live]).toEqual([1, 0]);
  await minutes(page, 2);
  await expect(page.locator('#mode')).toHaveText('Live');
  await expect(page.locator('#not-live')).toBeHidden();
  await expect(tile(page, 'week')).toContainText('Last 7 days');
});

test('does not ask for everything every minute while only the live part answers', async ({ page, watch }) => {
  await open(page, watch, 'whole-fails');
  await expect(page.locator('#mode')).toHaveText('Snapshot');
  await minutes(page, 5);
  // The first, and one more when the live part first came: after that it waits for its turn.
  expect(count(watch).whole).toBe(2);
  expect(count(watch).live).toBeGreaterThanOrEqual(3);
  await expect(page.locator('#not-live')).toBeVisible();
});

test('asks for the live parts every minute and for the rest every ten, and never for both at once', async ({ page, watch }) => {
  // Each question for figures, with the moment by the page’s own clock.
  await page.addInitScript(() => {
    const real = window.fetch;
    const asked: [string, number][] = [];
    Object.assign(window, { asked });
    window.fetch = (input, init) => {
      if (String(input).startsWith('/api/stats')) asked.push([String(input).includes('part=live') ? 'live' : 'whole', Date.now()]);
      return real(input, init);
    };
  });
  await open(page, watch, 'quiet');
  await holdClock(page);
  await expect(page.locator('#how-often')).toHaveText(
    'While this page is in use, “live now” and the last hour are asked for every minute, the other figures every 10 minutes and the site’s health every 5 minutes. Nothing is asked while the tab is hidden, after a minute without focus or after 10 minutes without a sign of you, but for one question for the figures when the page is first seen.',
  );
  const log = () => page.evaluate(() => (window as unknown as { asked: [string, number][] }).asked);
  const times = async (kind: string) => (await log()).filter(([of]) => of === kind).map(([, at]) => at);
  const gaps = (at: number[]) => at.slice(1).map((time, i) => time - at[i]);

  await page.clock.runFor(45_000);
  expect((await log()).map(([kind]) => kind)).toEqual(['whole']);
  await minutes(page, 12);
  const [whole, live] = [await times('whole'), await times('live')];
  expect(whole).toHaveLength(2);
  expect(live.length).toBeGreaterThanOrEqual(10);
  for (const gap of gaps(whole)) expect(gap).toBeGreaterThanOrEqual(10 * 60_000);
  for (const gap of gaps(live)) expect(gap).toBeGreaterThanOrEqual(60_000);
  // After the whole answer, which has the live parts in it, the next question for them is a minute on.
  expect(Math.min(...live.filter((at) => at > whole[1])) - whole[1]).toBeGreaterThanOrEqual(60_000);
  expect(count(watch).health).toBeLessThanOrEqual(3);

  // Back after a quarter of an hour out of sight, both are due at once: only the whole is asked.
  const hidden = (state: string) =>
    page.evaluate((now) => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => now });
      document.dispatchEvent(new Event('visibilitychange'));
    }, state);
  await hidden('hidden');
  await page.clock.fastForward(15 * 60_000);
  const before = (await log()).length;
  await hidden('visible');
  await page.clock.runFor(5_000);
  await page.waitForTimeout(400);
  expect((await log()).slice(before).map(([kind]) => kind)).toEqual(['whole']);
});

test('stops asking after ten minutes without a sign, says so, and goes on at any sign', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  await holdClock(page);
  const paused = page.locator('#paused');
  await page.clock.runFor(9 * 60_000);
  await expect(paused).toBeEmpty();
  await page.clock.runFor(2 * 60_000);
  await expect(paused).toContainText('Paused: nothing has moved here for 10 minutes');
  await expect(page.locator('#mode')).toHaveText('Paused');
  // After a failed ask, where the clock ran past one that was still on its way, the failure is said before it.
  await expect(page.locator('[data-stamp="headline"]')).toContainText('Paused. The last half hour as of ');
  await page.waitForTimeout(400);
  const before = watch.asked.length;
  const github = watch.github.length;
  await page.clock.runFor(30 * 60_000);
  expect([watch.asked.length, watch.github.length]).toEqual([before, github]);

  // Pressed as a screen reader presses it: a pointer on its way to the button has resumed before it arrives.
  await paused.getByRole('button', { name: 'Resume' }).dispatchEvent('click');
  await expect(paused).toBeEmpty();
  await expect(page.locator('#mode')).toHaveText('Live');
  await expect.poll(() => count(watch).whole).toBeGreaterThan(1);

  const signs = {
    'a key': () => page.keyboard.press('Shift'),
    'the wheel': () => page.mouse.wheel(0, 200),
    'the window’s focus': () => page.evaluate(() => window.dispatchEvent(new Event('focus'))),
  };
  for (const [what, act] of Object.entries(signs)) {
    await page.clock.runFor(11 * 60_000);
    await expect(paused, `paused again before ${what}`).toContainText('Paused');
    await act();
    await expect(paused, `gone on at ${what}`).toBeEmpty();
    // After a scroll WebKit says that the pointer moved, where it rests, and the first such word after a load counts
    // as a sign: it is let come before the clock goes on.
    await page.waitForTimeout(1000);
  }
});

test('a scroll that nobody made is no sign, however often it comes, and asks nothing', async ({ page, watch }) => {
  await open(page, watch, 'quiet', 'narrow');
  await holdClock(page);
  const paused = page.locator('#paused');
  const scrolls = () => page.evaluate(() => (window as unknown as { scrolls: number }).scrolls);
  const where = () => page.evaluate(() => window.scrollY);
  const answered = () => expect.poll(() => page.evaluate(() => (window as unknown as { onItsWay: number }).onItsWay)).toBe(0);
  // Room that moves from below the window to above it, as when the page writes longer words in one place and shorter
  // ones in another: the page stays as long, and the browser scrolls by itself to keep the reader's place.
  await page.evaluate(() => {
    const above = Object.assign(document.createElement('div'), { id: 'room-above' });
    const below = Object.assign(document.createElement('div'), { id: 'room-below' });
    below.style.height = '800px';
    document.querySelector('.tiles')!.after(above);
    document.getElementById('figures')!.append(below);
    Object.assign(window, { scrolls: 0 });
    window.addEventListener('scroll', () => (window as unknown as { scrolls: number }).scrolls++, { passive: true });
  });
  // Somebody has come to the middle of the page with the wheel, reads there, and leaves the pointer where it is.
  await page.mouse.move(180, 400);
  await page.mouse.wheel(0, 2000);
  await expect.poll(where).toBeGreaterThan(1500);
  await page.waitForTimeout(1000);
  await page.clock.runFor(11 * 60_000);
  await expect(paused).toContainText('Paused: nothing has moved here');
  await answered();
  const before = { asked: watch.asked.length, github: watch.github.length, scrolls: await scrolls() };

  // Twenty minutes, with 20 pixels of room moved every half minute. The browser keeps the place of what is read, and
  // the page scrolls by itself. WebKit does so only now and then while the test holds the page's clock: where it has
  // not, the page's script scrolls as the browser would have, which is no sign of anybody either.
  let kept = 0;
  for (let i = 1; i <= 40; i++) {
    const from = await where();
    await page.evaluate((moved) => {
      document.getElementById('room-above')!.style.height = `${moved}px`;
      document.getElementById('room-below')!.style.height = `${800 - moved}px`;
    }, 20 * i);
    await page.waitForTimeout(300);
    if (Math.round((await where()) - from) === 20) kept++;
    else await page.evaluate(() => window.scrollBy(0, 20));
    await expect.poll(async () => Math.round((await where()) - from)).toBeGreaterThanOrEqual(20);
    for (let left = 30_000; left > 0; left -= 5_000) {
      await page.clock.runFor(5_000);
      await answered();
    }
  }
  const made = (await scrolls()) - before.scrolls;
  const asked = { 'the stand-in': watch.asked.length - before.asked, GitHub: watch.github.length - before.github };
  console.log(
    `${test.info().project.name}: ${made} scrolls that nobody made in 20 minutes, ${kept} of the 40 the browser's own; questions then to the stand-in ${asked['the stand-in']}, to GitHub ${asked.GitHub}`,
  );
  expect(made).toBeGreaterThanOrEqual(40);
  expect({ asked, paused: await paused.textContent() }).toEqual({ asked: { 'the stand-in': 0, GitHub: 0 }, paused: expect.stringContaining('Paused') });

  // Somebody's own scroll with the keys, with nothing focused, goes on at once: the key is the sign.
  await page.keyboard.press('PageDown');
  await expect(paused).toBeEmpty();
});

/**
 * A page with scroll bars that take room, as on a computer with a mouse, in a browser of its own: Chromium without a
 * screen hides them unless told not to. Firefox and WebKit without a screen have only the thin kind that lies over
 * the page and gives nothing to press on, and a test that needs them is skipped there.
 */
const withScrollBars = test.extend({
  page: async ({ playwright, browserName, baseURL, locale, timezoneId, viewport }, use) => {
    const browser = await playwright[browserName].launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
    await use(await browser.newPage({ baseURL, locale, timezoneId, viewport }));
    await browser.close();
  },
});

withScrollBars('a drag of the scroll bar is a sign, also with the pointer resting on it', async ({ page, watch }) => {
  await open(page, watch, 'quiet', 'narrow');
  const bar = await page.evaluate(() => window.innerWidth - document.documentElement.clientWidth);
  withScrollBars.skip(bar === 0, 'no scroll bar that takes room in this browser here');
  await holdClock(page);
  const paused = page.locator('#paused');
  const x = WIDTHS.narrow.width - bar / 2;
  await page.mouse.move(x, 20);
  await page.clock.runFor(11 * 60_000);
  await expect(paused).toContainText('Paused: nothing has moved here');
  await page.mouse.down();
  await page.mouse.move(x, 300, { steps: 5 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(500);
  await expect(paused).toBeEmpty();
});

test('a pointer that rests is no sign, though the browser says that it moved, and one that does move is', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  await holdClock(page);
  const paused = page.locator('#paused');
  const moved = (x: number) => page.evaluate((at) => window.dispatchEvent(new PointerEvent('pointermove', { clientX: at, clientY: 40 })), x);
  await moved(20);
  await page.clock.runFor(11 * 60_000);
  await expect(paused).toContainText('Paused');
  await moved(20);
  await expect(paused).toContainText('Paused');
  await moved(21);
  await expect(paused).toBeEmpty();
});

test('a window without the focus says that it is paused and calls nothing live, and goes on at once when it has the focus', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  await holdClock(page);
  const send = (type: string) => page.evaluate((name) => window.dispatchEvent(new Event(name)), type);
  const answered = () => expect.poll(() => page.evaluate(() => (window as unknown as { onItsWay: number }).onItsWay)).toBe(0);
  const paused = page.locator('#paused');
  const badge = page.locator('#mode');
  const headline = page.locator('[data-stamp="headline"]');
  const title = tile(page, 'live').locator('h3');
  // A date stands before a time once its day has passed. The tests take place at 15:20 India time
  // (playwright.config.ts), so here that happens only at the end, where the test moves the clock on a day.

  await send('blur');
  await page.clock.runFor(50_000);
  await expect(paused).toBeEmpty();
  await expect(badge).toHaveText('Live');
  await page.clock.runFor(20_000);
  await expect(paused).toContainText('Paused: this window has not had the focus for a minute');
  await expect(paused.getByRole('button', { name: 'Resume' })).toBeVisible();
  await expect(badge).toHaveText('Paused');
  await expect(badge).not.toHaveClass(/live/);
  // In the header still, where the badge of a live page is.
  await expect(page.locator('header.top #mode')).toBeInViewport();
  expect((await badge.boundingBox())!.y).toBeLessThan((await page.locator('header.top').boundingBox())!.height);
  await expect(title).toHaveText('Half hour before');
  await expect(headline).toHaveText(/^Paused\. The last half hour as of \d\d:\d\d:\d\d, the rest as of \d\d:\d\d$/);
  await taking(page, (path) => page.screenshot({ path: path('paused-focus-1440') }));

  await answered();
  const before = count(watch);
  await page.clock.runFor(20 * 60_000);
  expect(count(watch)).toEqual(before);
  // With the clock held, whatever is asked now is asked because of the focus alone.
  await send('focus');
  await expect(paused).toBeEmpty();
  await expect(badge).toHaveText('Live');
  await expect(title).toHaveText('Live now');
  await expect.poll(() => count(watch).whole).toBeGreaterThan(before.whole);
  await answered();
  await expect(headline).toHaveText(/^Live now as of /);

  // Left until another day, the stamps say which day their figures are of.
  await send('blur');
  await page.clock.runFor(70_000);
  await expect(badge).toHaveText('Paused');
  await answered();
  await page.clock.fastForward(24 * 60 * 60_000);
  await page.clock.runFor(2_000);
  await expect(headline).toHaveText(/^Paused\. The last half hour as of \d{1,2} \w{3}, \d\d:\d\d:\d\d, the rest as of \d{1,2} \w{3}, \d\d:\d\d$/);
  await expect(page.locator('[data-stamp="pages"]')).toHaveText(/^As of \d{1,2} \w{3}, \d\d:\d\d$/);
});

test('a snapshot that is paused is still called a snapshot', async ({ page, watch }) => {
  await open(page, watch, 'snapshot');
  await holdClock(page);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.clock.runFor(70_000);
  await expect(page.locator('#paused')).toContainText('Paused: this window has not had the focus');
  await expect(page.locator('#mode')).toHaveText('Snapshot');
  await expect(page.locator('[data-stamp="headline"]')).toContainText('Figures of');
});

test('a tab first seen without the focus gets its figures once, and never says that it is loading while paused', async ({ page, watch }) => {
  // Opened out of sight, in a window without the focus.
  await page.addInitScript(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.hasFocus = () => false;
  });
  const figures = await holdFigures(page);
  await page.goto('/');
  await holdClock(page);
  await page.clock.runFor(2 * 60_000);
  expect(watch.asked).toEqual([]);

  // Brought into view more than a minute later, still without the focus.
  await seen(page, 'visible');
  const paused = page.locator('#paused');
  const badge = page.locator('#mode');
  const title = tile(page, 'live').locator('h3');
  const loading = page.locator('#mode, [data-stamp]').filter({ hasText: 'Loading' });
  await expect(paused).toContainText('Paused: this window has not had the focus');
  // One question, for the whole of the figures. Its answer is still on the way.
  await expect.poll(() => watch.asked.length).toBe(1);
  expect(count(watch).whole).toBe(1);
  await expect(badge).toHaveText('Paused');
  await expect(title).toHaveText('Last half hour');
  await expect(loading).toHaveCount(0);

  figures.release();
  await expect(tile(page, 'live').locator('.value')).toHaveText('1 visitor');
  await expect(badge).toHaveText('Paused');
  await expect(title).toHaveText('Half hour before');
  await expect(page.locator('[data-stamp="headline"]')).toContainText('Paused. The last half hour as of ');
  await expect(page.locator('[data-stamp="health"]')).toHaveText('Paused');
  await expect(loading).toHaveCount(0);
  await taking(page, (path) => page.screenshot({ path: path('first-seen-1440') }));
  // Nothing more, however long.
  await page.clock.runFor(20 * 60_000);
  expect(count(watch)).toEqual({ whole: 1, live: 0, health: 0, github: 0 });

  // With the focus, everything goes on.
  await page.evaluate(() => {
    document.hasFocus = () => true;
    window.dispatchEvent(new Event('focus'));
  });
  await expect(paused).toBeEmpty();
  await expect(badge).toHaveText('Live');
  await expect(page.locator('[data-stamp="health"]')).toContainText('Checked at');
});

test('back from a stretch without asking, the figures are shown as the old ones until an answer has come', async ({ page, watch }) => {
  const figures = await holdFigures(page);
  figures.release();
  await open(page, watch, 'quiet');
  await holdClock(page);
  const event = (type: string) => page.evaluate((name) => window.dispatchEvent(new Event(name)), type);
  const answered = () => expect.poll(() => page.evaluate(() => (window as unknown as { onItsWay: number }).onItsWay)).toBe(0);
  const paused = page.locator('#paused');
  const badge = page.locator('#mode');
  const title = tile(page, 'live').locator('h3');
  const headline = page.locator('[data-stamp="headline"]');
  const height = () => page.locator('.tiles').evaluate((tiles) => tiles.getBoundingClientRect().height);
  const asLive = await height();
  /** Out of focus until the page pauses, and then long enough for its figures to be old. */
  const leave = async () => {
    await event('blur');
    await page.clock.runFor(70_000);
    await answered();
    await page.clock.runFor(60_000);
  };
  const old = async () => {
    await expect(paused).toBeEmpty();
    await expect(badge).toHaveText('Loading');
    await expect(badge).not.toHaveClass(/live/);
    await expect(title).toHaveText('Half hour before');
    await expect(headline).toHaveText(/^The last half hour as of /);
    // Nothing below the tiles has moved.
    expect(await height()).toBe(asLive);
  };
  const live = async () => {
    await expect(badge).toHaveText('Live');
    await expect(title).toHaveText('Live now');
    await expect(headline).toHaveText(/^Live now as of /);
  };

  // Back to the window.
  await leave();
  await expect(badge).toHaveText('Paused');
  figures.hold();
  await event('focus');
  await old();
  figures.release();
  await live();
  await answered();

  // Back to the tab.
  await seen(page, 'hidden');
  await page.clock.runFor(2 * 60_000);
  figures.hold();
  await seen(page, 'visible');
  await old();
  figures.release();
  await live();
  await answered();

  // Back to the window, and the answer does not come.
  await leave();
  figures.fail(true);
  await event('focus');
  await expect(badge).toHaveText('Not refreshed');
  await expect(title).toHaveText('Half hour before');
  await expect(headline).toContainText('The server answered 500. The last half hour as of ');
  await expect(headline).not.toContainText('Live now');
  await answered();
  figures.fail(false);
  await page.clock.runFor(61_000);
  await live();
});

test('a few seconds away change nothing: the figures stay live while the next answer comes', async ({ page, watch }) => {
  const figures = await holdFigures(page);
  figures.release();
  await open(page, watch, 'quiet');
  await holdClock(page);
  const said = () => page.evaluate(() => (window as unknown as { said: string[] }).said);
  // Every word that the badge and the first tile say from here on.
  await page.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    for (const element of [document.getElementById('mode')!, document.querySelector('[data-tile="live"] h3')!]) {
      new MutationObserver(() => said.push(element.textContent ?? '')).observe(element, { childList: true, characterData: true, subtree: true });
    }
  });

  // Five seconds in another tab.
  await seen(page, 'hidden');
  await page.clock.runFor(5_000);
  await seen(page, 'visible');
  // The next question for the live parts is answered two seconds after it goes out.
  figures.hold();
  const asked = count(watch).live;
  for (let i = 0; i < 70 && count(watch).live === asked; i++) {
    await page.clock.runFor(1_000);
    await page.waitForTimeout(100);
  }
  expect(count(watch).live).toBe(asked + 1);
  await page.clock.runFor(2_000);
  figures.release();
  await expect.poll(() => page.evaluate(() => (window as unknown as { onItsWay: number }).onItsWay)).toBe(0);
  await page.clock.runFor(2_000);
  expect(await said()).toEqual([]);
  await expect(page.locator('#mode')).toHaveText('Live');
});

test('the tiles keep their height at every width as the page pauses, comes back and fails to refresh', async ({ page, watch }) => {
  const figures = await holdFigures(page);
  figures.release();
  await open(page, watch, 'quiet');
  await holdClock(page);
  const event = (type: string) => page.evaluate((name) => window.dispatchEvent(new Event(name)), type);
  const answered = () => expect.poll(() => page.evaluate(() => (window as unknown as { onItsWay: number }).onItsWay)).toBe(0);
  const badge = page.locator('#mode');
  const title = tile(page, 'live').locator('h3');
  /** The height of the tiles at each width, in the state the page is in now. */
  const heights = async () => {
    const at: Record<number, number> = {};
    for (const width of [320, 360, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      at[width] = await page.locator('.tiles').evaluate((tiles) => tiles.getBoundingClientRect().height);
    }
    return at;
  };
  const live = await heights();

  await event('blur');
  await page.clock.runFor(70_000);
  await expect(badge).toHaveText('Paused');
  await expect(title).toHaveText('Half hour before');
  await answered();
  const paused = await heights();

  // Back, with the answer still to come.
  await page.clock.runFor(60_000);
  figures.hold();
  await event('focus');
  await expect(badge).toHaveText('Loading');
  await expect(title).toHaveText('Half hour before');
  const back = await heights();

  // And it does not come.
  figures.fail(true);
  figures.release();
  await expect(badge).toHaveText('Not refreshed');
  const failed = await heights();

  expect({ paused, back, failed }).toEqual({ paused: live, back: live, failed: live });
});

test('figures are called live only while the last question for them was answered, and lately', async ({ page, watch }) => {
  const figures = await holdFigures(page);
  const badge = page.locator('#mode');
  const title = tile(page, 'live').locator('h3');
  const headline = page.locator('[data-stamp="headline"]');
  const answered = () => expect.poll(() => page.evaluate(() => (window as unknown as { onItsWay: number }).onItsWay)).toBe(0);
  /** Moves the clock on, with somebody there, a few seconds at a time, and lets each answer come in. */
  const wait = async (ms: number) => {
    await sign(page);
    for (let left = ms; left > 0; left -= 5_000) {
      await page.clock.runFor(Math.min(left, 5_000));
      await answered();
    }
  };
  const live = async () => {
    await expect(badge).toHaveText('Live');
    await expect(badge).toHaveClass(/live/);
    await expect(title).toHaveText('Live now');
    await expect(headline).toHaveText(/^Live now as of \d\d:\d\d:\d\d, the rest as of \d\d:\d\d$/);
  };
  /** The figures are shown as the old ones, with why they were not refreshed and when they are from. */
  const notRefreshed = async (why: string) => {
    await expect(badge).toHaveText('Not refreshed');
    await expect(badge).not.toHaveClass(/live/);
    await expect(title).toHaveText('Half hour before');
    await expect(headline).toHaveText(new RegExp(`^Not refreshed at \\d\\d:\\d\\d\\. ${why} The last half hour as of \\d\\d:\\d\\d:\\d\\d, the rest as of \\d\\d:\\d\\d$`));
  };

  // The first question fails: there are no figures, and nothing says that there are.
  figures.fail(true);
  figures.release();
  await page.goto('/');
  await holdClock(page);
  await expect(badge).toHaveText('No figures');
  await expect(page.getByRole('alert')).toContainText('The server answered 500.');
  await expect(tile(page, 'live')).toBeHidden();

  // It is asked again a minute on, and answered.
  figures.fail(false);
  await wait(61_000);
  await live();

  // A refresh fails: the figures stay, as the old ones.
  figures.fail(true);
  await wait(61_000);
  await notRefreshed('The server answered 500\\.');
  // The next is answered.
  figures.fail(false);
  await wait(61_000);
  await live();

  // Offline.
  figures.offline(true);
  await wait(61_000);
  await notRefreshed('The server could not be reached\\.');
  figures.offline(false);
  await wait(61_000);
  await live();

  // An answer that is late is waited for a few seconds, and then the figures are the old ones until it comes.
  figures.hold();
  const asked = count(watch).live;
  for (let i = 0; i < 62 && count(watch).live === asked; i++) {
    await page.clock.runFor(1_000);
    await page.waitForTimeout(100);
  }
  expect(count(watch).live).toBe(asked + 1);
  await page.clock.runFor(3_000);
  await expect(badge).toHaveText('Live');
  await page.clock.runFor(8_000);
  await expect(badge).toHaveText('Loading');
  await expect(badge).not.toHaveClass(/live/);
  await expect(title).toHaveText('Half hour before');
  await expect(headline).toHaveText(/^The last half hour as of \d\d:\d\d:\d\d, the rest as of \d\d:\d\d$/);
  figures.release();
  await live();

  // Answers that come as they should leave the badge as it is, from one to the next.
  await page.evaluate(() => {
    const badge = document.getElementById('mode')!;
    const said: string[] = [];
    Object.assign(window, { said });
    new MutationObserver(() => said.push(badge.textContent ?? '')).observe(badge, { childList: true, characterData: true, subtree: true });
  });
  const before = count(watch).live;
  await wait(3 * 61_000);
  expect(count(watch).live - before).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).toEqual([]);
  await live();
});

/** What the server on this machine answers to a request for `path` that names `host`, as Vercel would hand it on. */
const under = (origin: string, host: string, path: string) =>
  new Promise<{ status: number; headers: Record<string, string>; body: Buffer }>((resolve, reject) => {
    request({ host: '127.0.0.1', port: new URL(origin).port, path, headers: { host } }, (response) => {
      const parts: Buffer[] = [];
      response.on('data', (part: Buffer) => parts.push(part));
      response.on('end', () => {
        const own = Object.entries(response.headers).filter(([name]) => !['connection', 'content-length', 'keep-alive', 'transfer-encoding'].includes(name));
        resolve({ status: response.statusCode!, headers: Object.fromEntries(own) as Record<string, string>, body: Buffer.concat(parts) });
      });
    })
      .on('error', reject)
      .end();
  });

// Without the watch of the other tests: here the page is at another address than the server, which stands in for it.
base('under the short name the page shows no figures and points to the long address', async ({ page, baseURL }) => {
  const SHORT = 'https://hushclerk-admin.vercel.app';
  const LONG = 'https://hushclerk-admin-surendras-projects-33d37bc6.vercel.app/';
  const problems: string[] = [];
  page.on('pageerror', (error) => problems.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) problems.push(message.text());
  });
  await page.route(`${SHORT}/**`, async (route) => {
    const url = new URL(route.request().url());
    await route.fulfill(await under(baseURL!, url.host, url.pathname + url.search));
  });
  await page.route('https://api.github.com/**', (route) =>
    route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: route.request().url().includes('/actions/runs') ? GITHUB.runs : GITHUB.issues }),
  );
  await page.setViewportSize(WIDTHS.phone);
  await page.goto(`${SHORT}/`);
  const problem = page.getByRole('alert');
  await expect(problem).toContainText('No figures are served at this address.');
  await expect(problem.getByRole('link')).toHaveAttribute('href', LONG);
  await expect(problem.getByRole('link')).toHaveText(LONG);
  await expect(page.locator('#mode')).toHaveText('No figures');
  for (const section of await page.locator('[data-figures]').all()) await expect(section).toBeHidden();
  await fits(page);
  expect(problems).toEqual([]);
  // After the look at the errors: to take a picture, WebKit is given a style that the page's policy refuses.
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/short-name-390-${base.info().project.name}.png` });
});

test('asks nothing while the tab is hidden, or once the window has been without focus for a minute', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  const send = (type: string) => page.evaluate((name) => window.dispatchEvent(new Event(name)), type);
  // Out of focus for less than a minute: as before.
  await send('blur');
  await page.clock.runFor(30_000);
  await send('focus');
  await minutes(page, 1);
  expect(count(watch).live).toBe(1);

  await send('blur');
  await page.clock.runFor(61_000);
  await page.waitForTimeout(400);
  const without = watch.asked.length;
  await minutes(page, 8);
  expect(watch.asked).toHaveLength(without);
  await send('focus');
  await expect.poll(() => watch.asked.length).toBeGreaterThan(without);

  const hidden = (value: boolean) =>
    page.evaluate(
      (state) => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        document.dispatchEvent(new Event('visibilitychange'));
      },
      value ? 'hidden' : 'visible',
    );
  await page.waitForTimeout(400);
  await hidden(true);
  const unseen = watch.asked.length;
  await minutes(page, 8);
  expect(watch.asked).toHaveLength(unseen);
  await hidden(false);
  await expect.poll(() => watch.asked.length).toBeGreaterThan(unseen);
});

test('a check or an alert with a hostile name or address stays text, and no link leads out of the repository', async ({ page, watch }) => {
  const elsewhere = [
    'javascript:alert(7)',
    'https://github.com.evil.example/x',
    'https://github.com/somebody-else/repository/pull/1',
    `https://github.com/${REPO}@evil.example/x`,
    `https://github.com/${REPO}/../../somebody-else/repository`,
  ];
  watch.answer = (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: route.request().url().includes('/actions/runs')
        ? { workflow_runs: elsewhere.map((url, i) => run(i + 1, `${HOSTILE.path} ${i}`, 'success', { html_url: url })) }
        : elsewhere.map((url, i) => ({ number: i + 1, title: `${HOSTILE.referrer} ${i}`, html_url: url })),
    });
  await open(page, watch, 'quiet');
  await expect(page.locator('#checks tbody tr')).toHaveCount(elsewhere.length);
  await expect(page.locator('#checks')).toContainText(`${HOSTILE.path} 4`);
  await expect(page.locator('#alerts')).toContainText(`${HOSTILE.referrer} 4`);
  await expect(page.locator('#checks a, #alerts a')).toHaveCount(0);
  await expect(page.locator('#checks img, #alerts script')).toHaveCount(0);
});

test('a date from GitHub that cannot be read leaves a dash, and the panel works after a reload', async ({ page, watch }) => {
  watch.answer = (route) =>
    route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: route.request().url().includes('/actions/runs') ? { workflow_runs: [run(1, 'CI', 'success', { updated_at: 'soon' })] } : [],
    });
  await open(page, watch, 'quiet');
  for (let n = 0; n < 2; n++) {
    await expect(page.locator('#checks tbody tr td').last()).toHaveText('–');
    await expect(page.locator('#alerts')).toHaveText('No open alerts.');
    if (n === 0) await page.reload();
  }
});

test('a list that was cut says that only the first of it is listed', async ({ page, watch }) => {
  const answer = await (await page.request.get('/api/stats', { headers: { 'x-scenario': 'quiet' } })).json();
  for (const name of ['sources', 'devices', 'browsers', 'systems']) answer[name].more = true;
  answer.campaigns = { rows: [{ value: 'newsletter', visitors: 1, views: 1 }], more: true };
  await page.route('**/api/stats*', (route) => route.fulfill({ json: answer }));
  await open(page, watch, 'quiet');
  for (const table of ['referrers', 'campaigns', 'devices', 'browsers', 'systems']) {
    await expect(page.locator(`#${table} tfoot`)).toHaveText('Only those with the most visitors are listed.');
  }
  await expect(page.locator('#countries tfoot')).toHaveCount(0);
});

test('an answer that is not whole is refused whole, and the page is not left half filled', async ({ page, watch }) => {
  // The fixture stands in for GitHub and the functions; the answers for the figures are this test's own.
  watch.scenario = 'quiet';
  for (const body of [{}, { mode: '<b>bold</b>' }, 'text', { mode: 'live', generatedAt: 'soon', timeZone: '<img>' }]) {
    await page.unroute('**/api/stats*');
    await page.route('**/api/stats*', (route) => route.fulfill({ json: body }));
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('The page could not show the answer.');
    await expect(page.locator('#mode')).toHaveText('No figures');
    await expect(page.locator('#mode')).toHaveAttribute('class', /^badge( (live|snapshot))?$/);
    for (const section of await page.locator('[data-figures]').all()) await expect(section).toBeHidden();
  }
});

test.describe('without figures', () => {
  for (const [scenario, message] of [
    ['one-project-bare', ONE_PROJECT],
    ['no-snapshot', 'No figures were taken when this page was published, and there is no access token yet.'],
    ['signed-out', 'You have been signed out of Vercel. Reload the page to sign in again.'],
  ]) {
    test(`${scenario}: it says why`, async ({ page, watch }) => {
      watch.scenario = scenario;
      await page.goto('/');
      const problem = page.getByRole('alert');
      await expect(problem).toContainText('No figures to show');
      await expect(problem).toContainText(message);
      await expect(page.locator('#mode')).toHaveText('No figures');
      // Said once, at the top: no part that would hold figures is left standing empty.
      await expect(page.locator('[data-figures]')).toHaveCount(6);
      for (const section of await page.locator('[data-figures]').all()) await expect(section).toBeHidden();
      await expect(page.getByRole('heading', { name: 'Site health' })).toBeVisible();
    });
  }
});

test('before the answers are in, each panel says “Loading” once', async ({ page, watch }) => {
  // No answer comes while this looks.
  await page.route('**/api/**', () => {});
  watch.answer = () => new Promise(() => {});
  await page.goto('/');
  await expect(page.locator('#mode')).toHaveText('Loading');
  const loading = await page.locator('main > section, main > div > section').evaluateAll((panels) =>
    panels.map((panel) => (panel as HTMLElement).innerText.match(/Loading/g)?.length ?? 0),
  );
  expect(Math.max(...loading)).toBe(1);
});

test('a site that is partly down shows which addresses', async ({ page, watch }) => {
  await open(page, watch, 'site-down');
  await expect(page.locator('#health-summary')).toHaveText('2 of 13 addresses do not answer as they should.');
  await expect(page.locator('#addresses tr', { hasText: 'Home' })).toContainText('500, not 200');
  await expect(page.locator('#addresses tr', { hasText: 'Batch Replace' })).toContainText('Timed out');
});

test('a refresh that fails keeps the figures and says so where they stand', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  watch.scenario = 'failing';
  await page.clock.fastForward(10 * 60_000);
  await sign(page);
  await expect(page.locator('[data-stamp="pages"]')).toContainText('Not refreshed at');
  await expect(page.locator('[data-stamp="pages"]')).toContainText('Vercel did not accept the question. As of');
  await expect(tile(page, 'week').locator('.value')).toHaveText('9 visitors');
  await expect(page.locator('#pages-tools')).toContainText('Batch Replace');
  await expect(page.locator('#problem')).toBeHidden();

  // With figures on the page, a failed ask waits its usual turn.
  watch.scenario = 'quiet';
  await minutes(page, 10);
  await expect(page.locator('[data-stamp="pages"]')).not.toContainText('Not refreshed');
  await expect(page.locator('[data-stamp="pages"]')).toContainText('As of');
});

test('a refresh does not move what is being read', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  const heading = page.getByRole('heading', { name: 'Where visitors come from' });
  await heading.scrollIntoViewIfNeeded();
  const where = () => heading.evaluate((element) => [Math.round(element.getBoundingClientRect().top), Math.round(window.scrollY)]);
  const before = await where();
  await page.clock.runFor(61_000);
  await page.clock.fastForward(10 * 60_000);
  // A key is a sign that does not scroll or point.
  await page.keyboard.press('Shift');
  await expect(page.locator('[data-stamp="pages"]')).toContainText('As of');
  await page.clock.runFor(2_000);
  expect(await where()).toEqual(before);
});

test('GitHub is asked once in ten minutes, also across reloads, and a refusal is said plainly', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  await page.reload();
  await expect(page.locator('#checks tbody tr')).toHaveCount(5);
  expect(watch.github).toHaveLength(2);

  watch.answer = (route) =>
    route.fulfill({
      status: 403,
      json: { message: 'API rate limit exceeded' },
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'X-RateLimit-Remaining, X-RateLimit-Reset',
        'X-RateLimit-Remaining': '0',
        'X-RateLimit-Reset': String(Math.floor(standInNow() / 1000) + 3600),
      },
    });
  await page.clock.fastForward(11 * 60_000);
  await sign(page);
  await expect.poll(() => watch.github.length).toBe(4);
  await expect(page.locator('#github-note')).toContainText('GitHub is not answering more requests from this address this hour. It is asked again after');
  // What it said before stays on the page, and it is left alone until it said.
  await expect(page.locator('#checks tbody tr')).toHaveCount(5);
  await page.clock.fastForward(20 * 60_000);
  await page.reload();
  await expect(page.locator('#github-note')).toContainText('this hour');
  expect(watch.github).toHaveLength(4);
});

test('the keyboard reaches everything, and reads the chart column by column', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  const focused = () =>
    page.evaluate(() => {
      const element = document.activeElement!;
      return element.id || element.getAttribute('data-range') || element.textContent!.replace(/\s+/g, ' ').trim().slice(0, 40);
    });
  const reached: string[] = [];
  // WebKit moves to links only with Alt held, as Safari does unless told otherwise.
  const tab = test.info().project.name === 'webkit' ? 'Alt+Tab' : 'Tab';
  for (let n = 0; n < 40; n++) {
    await page.keyboard.press(tab);
    const now = await focused();
    reached.push(now);
    if (now === 'Show as a table') await page.keyboard.press('Enter');
    if (now === 'privacy page') break;
  }
  expect(reached).toEqual(expect.arrayContaining(['Skip to the figures', 'days', 'hours', 'minutes', 'chart', 'Show as a table']));
  expect(reached).toEqual(expect.arrayContaining(['Vercel’s analytics', 'Google Search Console', 'GitHub Actions', 'privacy page', 'Lighthouse', '#12 Lighthouse: the check fails']));
  // The table opened on the way, and its scrolling box is the next stop.
  expect(reached[reached.indexOf('Show as a table') + 1]).toContain('Visitors and page views');

  await page.getByRole('button', { name: 'Last hour' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Last hour' })).toHaveAttribute('aria-pressed', 'true');
  await page.locator('#chart').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#chart-said')).toHaveText(/^\d\d:\d\d: 0 visitors, 0 page views$/);
  await expect(page.locator('#chart .tip')).toBeVisible();
  for (let n = 0; n < 3; n++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('#chart-said')).toHaveText(/^\d\d:\d\d: 1 visitor, 1 page view$/);
  await pictureOfChart(page, 'chart-keyboard-1440');
  await page.keyboard.press('Home');
  await expect(page.locator('#chart-said')).toContainText('0 visitors');
  await page.keyboard.press('Escape');
  await expect(page.locator('#chart .tip')).toBeHidden();
});

test('pointing at a column names it and gives both figures', async ({ page, watch }) => {
  await open(page, watch, 'quiet');
  await page.locator('#chart path.visitors').last().hover();
  await expect(page.locator('#chart .tip')).toContainText('3 visitors');
  await pictureOfChart(page, 'chart-pointed-1440');
  await expect(page.locator('#chart .tip')).toContainText('4 page views');
  await page.mouse.move(0, 0);
  await expect(page.locator('#chart .tip')).toBeHidden();
});

test('nothing moves for someone who asked for less motion, or for anyone', async ({ page, watch }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page, watch, 'quiet');
  expect(await page.evaluate(() => document.getAnimations().length)).toBe(0);
  expect(await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => parseFloat(getComputedStyle(e).transitionDuration) > 0).length)).toBe(0);
});

for (const width of ['wide', 'phone'] as const) {
  for (const state of ['snapshot', 'quiet', 'empty', 'busy', 'one-project', 'one-project-bare', 'site-down']) {
    test(`${state} at ${WIDTHS[width].width}: fits the window and passes the accessibility rules`, async ({ page, watch }) => {
      const bare = state === 'one-project-bare';
      if (bare) {
        await page.setViewportSize(WIDTHS[width]);
        watch.scenario = state;
        await page.goto('/');
        await expect(page.getByRole('alert')).toBeVisible();
        await expect(page.locator('[data-stamp="health"]')).not.toHaveText('Loading');
      } else {
        await open(page, watch, state, width);
      }
      await fits(page);
      await picture(page, `${state}-${WIDTHS[width].width}`);
      // With the table of the chart open, so that it is checked too.
      if (!bare) await page.locator('summary', { hasText: 'Show as a table' }).click();
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => `${id}: ${nodes.map((node) => node.target.join(' ')).join(', ')}`)).toEqual([]);
      await fits(page);
    });
  }
}
