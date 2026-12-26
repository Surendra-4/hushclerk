import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { guides } from '../src/config/guides';
import { routes } from '../src/config/routes';
import { batchReplace } from '../src/content/batch-replace';
import { sampleMbox } from './fixtures/mail/sample-mail';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

const fixture = (path: string): string => fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url));

/** How far the page itself scrolls sideways, in pixels. What scrolls in a box of its own does not count. */
const sideways = (page: Page): Promise<number> =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.describe('on the narrowest phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  // An active licence makes the header as wide as it gets.
  test.beforeEach(async ({ page }) => {
    await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all']));
  });

  test('no page scrolls sideways', async ({ page }) => {
    const wide: Record<string, number> = {};
    for (const path of [...routes, '/no-such-page/']) {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.getByRole('button', { name: 'Licence active' })).toBeVisible();
      const over = await sideways(page);
      if (over > 0) wide[path] = over;
    }
    expect(wide).toEqual({});
  });

  for (const [path, file, shown] of [
    ['/batch-replace/', fixture('replace/Company files/Letters/Offer letter.docx'), '1 file'],
    ['/access-to-excel/', fixture('access/every-type.accdb'), 'every-type.accdb'],
    ['/mbox-viewer/', { name: 'Mail.mbox', mimeType: 'application/mbox', buffer: Buffer.from(sampleMbox()) }, 'Mail.mbox'],
    ['/xer-viewer/', fixture('xer/synthetic.xer'), 'Critical path'],
    ['/payslip-splitter/', fixture('payslip/payroll.pdf'), 'Split by employee'],
  ] as const) {
    test(`${path} with a file open starts at the top of the window and does not scroll sideways`, async ({ page }) => {
      await page.goto(path, { waitUntil: 'networkidle' });
      await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: /^Choose (a file|files)$/ }).click();
      await (await chooser).setFiles(file);
      await expect(page.getByRole('heading', { name: shown, exact: true })).toBeVisible();
      // The file's name shows while it is still being read, so this waits for the tool to take the page.
      const stage = page.locator('.tool-stage');
      await expect.poll(() => stage.evaluate((box) => Math.round(box.getBoundingClientRect().top))).toBe(16);
      expect(await sideways(page)).toBe(0);
    });
  }
});

test.describe('on the narrowest phone, without a licence', () => {
  // The longest amount is one in rupees.
  test.use({ viewport: { width: 320, height: 640 }, timezoneId: 'Asia/Kolkata' });

  test('the plans, a price box and an unlock panel fit', async ({ page }) => {
    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    expect(await sideways(page)).toBe(0);

    await page.goto('/xer-viewer/', { waitUntil: 'networkidle' });
    expect(await sideways(page)).toBe(0);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose a file' }).click();
    await (await chooser).setFiles(fixture('xer/synthetic.xer'));
    await page.getByRole('switch', { name: 'Mark critical activities' }).click();
    const panel = page.locator('.unlock');
    await expect(panel).toBeVisible();
    expect(await panel.evaluate((box) => box.scrollWidth - box.clientWidth)).toBe(0);
    expect(await sideways(page)).toBe(0);
  });
});

test('no step, statement or link is left alone on a line under a fuller one, and no link takes three lines', async ({ page }) => {
  const wrong: string[] = [];
  for (const path of [...routes, '/no-such-page/']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    for (const width of [1440, 1024, 900, 768, 700, 640, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const lines = await page.locator('.steps, .plain-list, .link-list').evaluateAll((lists) =>
        lists.map((list) => {
          const perLine = new Map<number, number>();
          for (const item of list.children) {
            const top = Math.round(item.getBoundingClientRect().top);
            perLine.set(top, (perLine.get(top) ?? 0) + 1);
          }
          return { name: list.className, counts: [...perLine.values()] };
        }),
      );
      for (const { name, counts } of lines) {
        if (counts.includes(1) && Math.max(...counts) > 1) wrong.push(`${path} at ${width}: ${name} ${counts.join(' + ')}`);
      }
      const tall = await page.locator('.link-list > a').evaluateAll((links) =>
        links
          .filter((link) => {
            const words = document.createRange();
            words.selectNodeContents(link);
            return words.getBoundingClientRect().height > 2.5 * Number.parseFloat(getComputedStyle(link).lineHeight);
          })
          .map((link) => link.textContent.trim()),
      );
      wrong.push(...tall.map((text) => `${path} at ${width}: “${text}” takes more than two lines`));
    }
  }
  expect(wrong).toEqual([]);
});

test('the footer has each link on one line, and folds a longer one before it sticks out', async ({ page }) => {
  await page.goto('/privacy/', { waitUntil: 'networkidle' });
  const footer = page.locator('.footer-grid');
  const measure = async (): Promise<string[]> => {
    const wrong: string[] = [];
    // On both sides of the widths where its columns change, and at the usual ones.
    for (const width of [320, 390, 703, 704, 863, 864, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const over = await footer.evaluate((grid) => grid.scrollWidth - grid.clientWidth);
      if (over > 0) wrong.push(`${width}: ${over}px too wide`);
      const folded = await footer.locator('.footer-links a').evaluateAll((links) =>
        links
          .filter((link) => {
            const words = document.createRange();
            words.selectNodeContents(link);
            return new Set([...words.getClientRects()].map(({ top }) => Math.round(top))).size > 1;
          })
          .map((link) => link.textContent),
      );
      if (folded.length > 0) wrong.push(`${width}: ${folded.join(', ')} folded`);
    }
    return wrong;
  };
  expect(await measure()).toEqual([]);

  // 32 characters, as long as src/content/copy.test.ts lets a link be, and most of them wide.
  await footer.locator('.footer-links a').evaluateAll((links) => {
    for (const link of links) link.textContent = 'Compare common mailbox documents';
  });
  expect((await measure()).filter((line) => line.includes('too wide'))).toEqual([]);
});

test('a table of facts has its columns where they fit and labels where they do not, an example has columns always, and none widens the page', async ({ page }) => {
  const wrong: string[] = [];
  let found = 0;
  for (const path of routes) {
    await page.goto(path, { waitUntil: 'networkidle' });
    // An example of a list is folded away under its question.
    await page.locator('.faq details').evaluateAll((all) => all.forEach((each) => each.setAttribute('open', '')));
    const tables = page.locator('.fact-table');
    found += await tables.count();
    if ((await tables.count()) === 0) continue;
    for (const width of [320, 390, 863, 864, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      if ((await sideways(page)) !== 0) wrong.push(`${path} at ${width}: the page scrolls sideways`);
      const drawn = await tables.evaluateAll((all) =>
        all.map((table) => ({
          // A word too long for its cell sticks out of it.
          fits: [...table.querySelectorAll('th, td')].every((cell) => cell.scrollWidth <= cell.clientWidth),
          // The room a table has is its parent less the parent's padding.
          inside: ((parent) => {
            if (parent === null) return false;
            const { paddingLeft, paddingRight } = getComputedStyle(parent);
            const room = parent.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
            return table.getBoundingClientRect().width <= room + 1;
          })(table.parentElement),
          example: table.hasAttribute('data-example'),
          heads: table.querySelector('thead')?.getClientRects().length !== 0,
          labels: [...table.querySelectorAll('.fact-label')].filter((label) => label.getClientRects().length > 0).length,
          facts: table.querySelectorAll('td').length,
        })),
      );
      for (const { fits, inside, example, heads, labels, facts } of drawn) {
        const columns = example || width >= 864;
        if (!fits) wrong.push(`${path} at ${width}: a cell is too narrow for its words`);
        if (!inside) wrong.push(`${path} at ${width}: a table is wider than its place`);
        if (heads !== columns || labels !== (columns ? 0 : facts)) wrong.push(`${path} at ${width}: heads ${heads}, ${labels} labels`);
      }
    }
  }
  expect(wrong).toEqual([]);
  expect(found).toBeGreaterThan(0);
});

test('the plan line of a guide breaks between its sentences, never inside one that the next line would hold', async ({ page }) => {
  const wrong: string[] = [];
  for (const { path } of guides) {
    await page.goto(path, { waitUntil: 'networkidle' });
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      const sentences = await page.locator('.hero .plan-line').first().locator('span').evaluateAll((all) =>
        all.map((sentence) => {
          const { top, bottom } = sentence.getBoundingClientRect();
          return { top, bottom };
        }),
      );
      expect(sentences.length, path).toBeGreaterThan(0);
      for (const [index, sentence] of sentences.entries()) {
        const before = sentences[index - 1];
        if (before === undefined) continue;
        // Either both stand on one line, or the later one starts under all of the earlier one.
        const beside = Math.abs(before.top - sentence.top) < 1 && Math.abs(before.bottom - sentence.bottom) < 1;
        const under = sentence.top >= before.bottom - 1;
        if (!beside && !under) wrong.push(`${path} at ${width}: sentence ${index + 1} starts on a line of the one before it`);
      }
    }
  }
  expect(wrong).toEqual([]);
});

test('in a column of text the ticks stand under the numbers of the steps, and the words of both start at one edge', async ({ page }) => {
  for (const path of [...guides.map((guide) => guide.path), '/privacy/']) {
    await page.goto(path, { waitUntil: 'networkidle' });
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const edges = await page.locator('.prose').first().evaluate((column) => ({
        words: [...column.querySelectorAll('ol > li > span, .ticks > li > span')].map((part) => Math.round(part.getBoundingClientRect().left)),
        marks: [...column.querySelectorAll('.ticks > li > .icon')].map((mark) => {
          const box = mark.getBoundingClientRect();
          return Math.round(box.left + box.width / 2);
        }),
        numbers: [...column.querySelectorAll('ol > li')].map((step) =>
          Math.round(step.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(step, '::before').width) / 2),
        ),
      }));
      expect(edges.marks.length, path).toBeGreaterThan(0);
      expect(edges.numbers.length, path).toBeGreaterThan(0);
      expect([...new Set(edges.words)], `${path} at ${width}: where the words start`).toHaveLength(1);
      expect([...new Set([...edges.marks, ...edges.numbers])], `${path} at ${width}: the middle of the marks and numbers`).toHaveLength(1);
    }
  }
});

test('a table of facts names itself, its columns and its rows to a screen reader', async ({ page }) => {
  const { table } = batchReplace;
  if (table === undefined) throw new Error('The page has no table');
  await page.goto('/batch-replace/');
  const drawn = page.getByRole('table', { name: table.caption, exact: true });
  const facts = table.rows.flatMap(([, ...cells]) => cells.map((cell, index) => ({ cell, column: table.columns[index + 1] })));
  await expect(drawn.getByRole('columnheader')).toHaveText([...table.columns]);
  await expect(drawn.getByRole('rowheader')).toHaveText(table.rows.map(([first]) => first ?? ''));
  await expect(drawn.getByRole('cell')).toHaveCount(facts.length);
  await expect(drawn.getByRole('cell').first()).toHaveAccessibleName(facts[0]?.cell ?? '');

  // Stacked, it is still a table, and each cell says once which column it is from: the heads are gone.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(drawn.getByRole('columnheader')).toHaveCount(0);
  await expect(drawn.getByRole('rowheader')).toHaveCount(table.rows.length);
  await expect(drawn.getByRole('cell')).toHaveText(facts.map(({ cell, column }) => `${column}: ${cell}`));
  await expect(page.getByRole('heading', { name: table.caption, exact: true, level: 2 })).toHaveCount(1);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('Escape closes the menu of the header and shows that its button has the focus', async ({ page }) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    const button = page.getByRole('button', { name: 'Menu', exact: true });
    const menu = page.locator('#site-menu');

    await button.click();
    await expect(menu).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
    await expect(page.locator('.site-menu-button:focus-visible')).toHaveCount(1);

    // From inside the menu as well. Safari's Tab key passes links by, so the focus is put on one.
    await button.click();
    await menu.getByRole('link').first().focus();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(page.locator('.site-menu-button:focus-visible')).toHaveCount(1);
  });
});
