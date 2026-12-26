import type { Page } from '@playwright/test';
import { guides } from '../src/config/guides';
import { toolPages } from '../src/config/tools';
import { NO_SCRIPTS, NOT_STARTED } from '../src/ui/problem';
import { SAMPLE_NOT_FETCHED } from '../src/ui/sample';
import { expect, test } from './helpers/host';
import type { Asked, Host } from './helpers/host';
import { patience } from './helpers/patience';
import { choose, chooseButton, fixture, trySample, workspace } from './helpers/tool-page';

/**
 * The site over a poor connection and on a slow computer: what a page weighs, how soon it can be read and
 * worked with, and what is said when the connection goes. The site is handed out compressed, as its host
 * on the web does it (helpers/host.ts).
 */

test.skip(({ browserName }) => browserName !== 'chromium', 'Only this browser lets its network and its processor be slowed down');

/** Chrome’s own settings of these names, which its developer tools also apply: bytes a second, and milliseconds. */
const NETWORKS = {
  'slow 3G': { latency: 2000, downloadThroughput: 50_000, uploadThroughput: 50_000 },
  'fast 3G': { latency: 562.5, downloadThroughput: 180_000, uploadThroughput: 84_375 },
} as const;
type Network = keyof typeof NETWORKS;

/** How many times slower than this machine: about a cheap phone. */
const PROCESSOR = 4;

/** Keeps a figure with the result of the test, and with E2E_FIGURES=1 prints it. */
function note(what: string, figure: string): void {
  test.info().annotations.push({ type: what, description: figure });
  if (process.env.E2E_FIGURES) console.log(`${what} ${figure}`);
}

async function slowDown(page: Page, network: Network): Promise<void> {
  const tools = await page.context().newCDPSession(page);
  await tools.send('Network.enable');
  await tools.send('Network.emulateNetworkConditions', { offline: false, ...NETWORKS[network] });
  await tools.send('Emulation.setCPUThrottlingRate', { rate: PROCESSOR });
}

const KINDS = ['document', 'style', 'script', 'font', 'image'] as const;

/** The parts of the typeface that pages are written in: the Latin letters, and the rupee sign. */
const LATIN = /\/inter-(latin|rupee)-opsz-normal\./;

/**
 * What a page needs before it is whole and works, as against what it fetches for later: the engine of its
 * tool with all the engine asks for, and the parts of the typeface for other alphabets.
 */
const isFirst = ({ path, by, fromWorker }: Asked): boolean =>
  !fromWorker && by !== 'worker' && by !== 'empty' && (by !== 'font' || LATIN.test(path));

const kB = (bytes: number): number => Math.round(bytes / 1000);
const sum = (all: readonly Asked[], part: 'sent' | 'whole'): number => all.reduce((total, each) => total + each[part], 0);

interface Weight {
  /** Kilobytes over the network for the first load, by kind. */
  first: Record<(typeof KINDS)[number], number>;
  /** The same, all together, and unpacked. */
  sent: number;
  whole: number;
  /** What comes after, over the network and unpacked. */
  laterSent: number;
  laterWhole: number;
}

function weigh(asked: readonly Asked[]): Weight {
  const first = asked.filter(isFirst);
  const later = asked.filter((each) => !isFirst(each));
  const ofKind = (kind: string): number => kB(sum(first.filter(({ by }) => by === kind), 'sent'));
  return {
    first: Object.fromEntries(KINDS.map((kind) => [kind, ofKind(kind)])) as Weight['first'],
    sent: kB(sum(first, 'sent')),
    whole: kB(sum(first, 'whole')),
    laterSent: kB(sum(later, 'sent')),
    laterWhole: kB(sum(later, 'whole')),
  };
}

/**
 * What each kind of page may weigh, in kilobytes over the network: the first load, and what comes after. About
 * a tenth more than it does, so that a picture, a library or a typeface that finds its way in fails the test.
 */
const BUDGETS: readonly { path: string; first: number; later: number }[] = [
  { path: '/', first: 125, later: 5 },
  { path: '/batch-replace/', first: 160, later: 450 },
  { path: '/access-to-excel/', first: 155, later: 350 },
  { path: '/olm-converter/', first: 175, later: 1000 },
  { path: '/xer-viewer/', first: 160, later: 1150 },
  { path: '/payslip-splitter/', first: 160, later: 1100 },
  { path: '/compare-xer-files/', first: 125, later: 5 },
  { path: '/pricing/', first: 130, later: 5 },
  { path: '/privacy/', first: 125, later: 5 },
  { path: '/no-such-page/', first: 125, later: 5 },
];

test.describe('what a page weighs', () => {
  for (const { path, first, later } of BUDGETS) {
    test(`${path} stays within ${first} kB, and ${later} kB for later`, async ({ page, host }) => {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
      // The engine asks for the fonts of a PDF once it has nothing better to do.
      await page.waitForTimeout(3000);
      await page.waitForLoadState('networkidle');
      const weight = weigh(host.asked);
      note('weight', JSON.stringify({ path, ...weight }));
      expect.soft(weight.sent, 'the first load').toBeLessThanOrEqual(first);
      expect.soft(weight.laterSent, 'what comes after').toBeLessThanOrEqual(later);
    });
  }
});

test.describe('in India', () => {
  test.use({ timezoneId: 'Asia/Kolkata' });

  test('the sign in a price does not bring in the letters of other languages', async ({ page, host }) => {
    for (const path of [guides[0].path, '/pricing/']) await page.goto(path, { waitUntil: 'networkidle' });
    await expect(page.getByText('₹').filter({ visible: true }).first()).toBeAttached();
    const fonts = new Set(host.asked.filter(({ by }) => by === 'font').map(({ path }) => path.replace(/\.[^/]*$/, '')));
    expect([...fonts].toSorted()).toEqual(['/_astro/inter-latin-opsz-normal', '/_astro/inter-rupee-opsz-normal']);
  });
});

test('every script a tool needs is named in its page, and none waits for another to ask for it', async ({ page, host }) => {
  for (const path of ['/batch-replace/', '/xer-viewer/']) {
    const before = host.asked.length;
    await page.goto(path, { waitUntil: 'networkidle' });
    const named = await page.locator('link[rel="modulepreload"]').evaluateAll((links) => links.map((link) => link.getAttribute('href')));
    const asked = host.asked.slice(before).filter(({ by, fromWorker }) => by === 'script' && !fromWorker);
    // One that the browser has from the page before is not asked for again.
    expect(asked.map(({ path: script }) => script).filter((script) => !named.includes(script)), path).toEqual([]);
    expect(host.asked.filter(({ found }) => !found)).toEqual([]);
  }
});

/** When the first words of the page were painted, in milliseconds from the moment it was asked for; null before that. */
const firstWords = (page: Page): Promise<number | null> =>
  page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null);

for (const path of ['/', '/batch-replace/', guides[0].path, '/pricing/', '/privacy/']) {
  test(`the words of ${path} do not wait for the typeface, and hardly move when it comes`, async ({ page, host }) => {
    const release = host.hold(/\.woff2$/);
    await page.addInitScript(() => {
      const moved = { total: 0 };
      (window as unknown as { moved: typeof moved }).moved = moved;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) moved.total += (entry as unknown as { value: number }).value;
      }).observe({ type: 'layout-shift', buffered: true });
    });
    await page.goto(path, { waitUntil: 'commit' });
    // Letters that wait for their typeface are laid out and not painted, and this does not count them.
    await expect.poll(() => firstWords(page)).not.toBeNull();
    expect(await page.evaluate(() => document.fonts.check('16px "Inter Variable"'))).toBe(false);
    await expect(page.locator('h1')).toBeVisible();

    release();
    await page.evaluate(() => document.fonts.ready);
    await expect.poll(() => page.evaluate(() => document.fonts.check('16px "Inter Variable"'))).toBe(true);
    await page.waitForTimeout(500);
    // Under 0.1 is what search engines call good.
    const moved = await page.evaluate(() => (window as unknown as { moved: { total: number } }).moved.total);
    note('moved', `${path} ${moved.toFixed(4)}`);
    expect(moved).toBeLessThan(0.1);
  });
}

/**
 * Seconds a visitor may wait for the first words, and for a tool that answers, counted from the press on the
 * link. On a quiet machine it is about 6 and 9 over slow 3G, and 2 and 5 over fast: a busy one is let off some.
 */
const PATIENT: Readonly<Record<Network, { words: number; tool: number }>> = {
  'slow 3G': { words: 10, tool: 15 },
  'fast 3G': { words: 5, tool: 9 },
};

for (const network of Object.keys(NETWORKS) as Network[]) {
  const { words, tool } = PATIENT[network];
  test.describe(`over ${network}, on a processor ${PROCESSOR} times slower`, () => {
    for (const path of ['/', guides[0].path, '/pricing/', '/privacy/']) {
      test(`${path} can be read within ${words} seconds`, async ({ page }) => {
        await slowDown(page, network);
        await page.goto(path, { waitUntil: 'commit', timeout: 60_000 * patience });
        await expect.poll(() => firstWords(page), { timeout: 60_000 * patience }).not.toBeNull();
        const at = ((await firstWords(page)) ?? 0) / 1000;
        note('words', `${network} ${path} ${at.toFixed(1)}`);
        expect(at).toBeLessThan(words * patience);
      });
    }

    for (const { path } of toolPages) {
      test(`${path} can be read within ${words} seconds and worked with within ${tool}`, async ({ page }) => {
        await slowDown(page, network);
        await page.goto(path, { waitUntil: 'commit', timeout: 60_000 * patience });
        const panel = page.locator('main astro-island');
        await panel.waitFor({ timeout: 60_000 * patience });
        const ready = await panel.evaluate(
          (island) =>
            new Promise<number>((resolve) => {
              if (!island.hasAttribute('ssr')) resolve(performance.now());
              else island.addEventListener('astro:hydrate', () => resolve(performance.now()), { once: true });
            }),
        );
        const at = ((await firstWords(page)) ?? 0) / 1000;
        note('tool', `${network} ${path} words ${at.toFixed(1)} tool ${(ready / 1000).toFixed(1)}`);
        expect(at).toBeGreaterThan(0);
        expect.soft(at, 'the first words').toBeLessThan(words * patience);
        expect.soft(ready / 1000, 'the tool').toBeLessThan(tool * patience);

        const chooser = page.waitForEvent('filechooser');
        await chooseButton(page).click();
        await chooser;
      });
    }
  });
}

/** Every script of the site but the ones written into its pages. */
const SCRIPTS = /^\/_astro\/.*\.js$/;

test('a button that is pressed before the tool has come is pressed for the visitor when it has', async ({ page, host }) => {
  const release = host.hold(SCRIPTS);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await chooseButton(page).click();
  await expect(chooseButton(page)).toHaveAttribute('aria-busy', 'true');
  const chooser = page.waitForEvent('filechooser');
  release();
  await (await chooser).setFiles(fixture('replace/Company files/Letters/Offer letter.docx'));
  await expect(workspace(page)).toBeVisible();
});

test('a file that is dropped before the tool has come is not opened in place of the page', async ({ page, host }) => {
  const release = host.hold(SCRIPTS);
  await page.goto('/batch-replace/', { waitUntil: 'commit' });
  await expect(chooseButton(page)).toBeVisible();
  const refused = await page.evaluate(() => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File(['a letter'], 'letter.docx'));
    return ['dragover', 'drop'].map((type) => !document.body.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true })));
  });
  expect(refused).toEqual([true, true]);
  release();
});

test('a tool that cannot be fetched says so in its place', async ({ page, host }) => {
  host.breakOff(/^\/_astro\/xer-viewer\..*\.js$/);
  await page.goto('/xer-viewer/');
  await expect(page.locator('.tool-stage').getByRole('alert')).toContainText(NOT_STARTED.message);
  await expect(page.locator('.tool-stage').getByRole('alert')).toContainText(NOT_STARTED.advice);
});

test.describe('without scripts', () => {
  test.use({ javaScriptEnabled: false });

  test('a tool says what it needs', async ({ page }) => {
    await page.goto('/access-to-excel/');
    // A search by text passes over whatever is there for want of scripts.
    const notice = page.locator('.tool-stage > noscript > .notice');
    await expect(notice).toBeVisible();
    expect(await notice.innerText()).toContain(NO_SCRIPTS.message);
    await expect(page.locator('.tool-stage .notice')).toHaveCount(1);
  });
});

/** Loads the page at full speed and waits until the engine of its tool is here too. */
async function openQuickly(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

test('a sample that takes its time says so, and can be given up', async ({ page }) => {
  await openQuickly(page, '/access-to-excel/');
  await slowDown(page, 'slow 3G');
  await trySample(page).click();
  await expect(page.locator('.dropzone')).toHaveAttribute('aria-busy', 'true');
  await expect(page.getByText('Fetching the sample')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sample database.mdb' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(trySample(page)).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // Asked for again, it arrives, however long that takes.
  await trySample(page).click();
  await expect(workspace(page)).toBeVisible({ timeout: 60_000 * patience });
});

/** The connection goes in the middle of a sample. */
async function loseConnection(page: Page, host: Host): Promise<void> {
  host.breakOff(/^\/samples\//);
  await trySample(page).click();
  await expect(page.getByRole('alert')).toContainText(SAMPLE_NOT_FETCHED.message);
  await expect(workspace(page)).toHaveCount(0);
  await page.context().setOffline(true);
}

for (const [path, file] of [
  ['/batch-replace/', 'replace/Company files/Letters/Offer letter.docx'],
  ['/access-to-excel/', 'access/every-type.accdb'],
  ['/xer-viewer/', 'xer/synthetic.xer'],
  ['/payslip-splitter/', 'payslip/payroll.pdf'],
] as const) {
  test(`${path} says when the connection goes in the middle of its sample, and opens a file without one`, async ({ page, host }) => {
    await openQuickly(page, path);
    await loseConnection(page, host);
    await choose(page, chooseButton(page), fixture(file));
    await expect(workspace(page)).toBeVisible();
    await expect(page.getByText(SAMPLE_NOT_FETCHED.message)).toHaveCount(0);
  });
}
