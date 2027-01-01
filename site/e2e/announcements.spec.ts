import type { Page } from '@playwright/test';
import { manyMessagesOlm } from './fixtures/mail/sample-mail';
import { mintTestLicence } from './helpers/licence';
import { listen } from './helpers/said';
import type { Said } from './helpers/said';
import { expect, test } from './helpers/test';
import { choose, chooseButton, fixture, madeUp, openSample, openTool, still, trySample, workspace } from './helpers/tool-page';

/**
 * What a visitor hears who does not see the page: that a file is being read, that it could not be used,
 * and how a job ended. Each is said once, in a place a screen reader knows from before, and no count is
 * read out while it goes up. Where the focus goes says the rest, and is in keyboard.spec.ts.
 */

const words = (said: readonly Said[]): string[] => said.map((each) => each.words);

/** A count on its way: "12 of 97 files", "120 matches in the 30 files checked so far". */
const COUNTING = /^Reading \d|so far|^\d[\d,]* of [\d,]+ \w+\.?$/;

/** `standing` is a line that says how things stand in a workspace, and comes with it. */
function expectNothingAmiss(said: readonly Said[], standing?: RegExp): void {
  expect(said.filter((each) => each.how === 'missed' && standing?.test(each.words) !== true)).toEqual([]);
  expect(words(said).filter((each) => COUNTING.test(each))).toEqual([]);
}

// Every test watches its pages for these, so each of these is to fail.
for (const [shape, html] of [
  ['an alert inside a status region', '<div role="status"><p role="alert">Twice</p></div>'],
  ['an alert inside an output', '<output><p role="alert">Twice</p></output>'],
  ['an alert inside a log', '<div role="log"><p role="alert">Twice</p></div>'],
  ['a status region inside an alert', '<div role="alert"><p role="status">Twice</p></div>'],
]) {
  test.fail(`a page with ${shape} fails its test`, async ({ page }) => {
    await page.goto('/about/');
    await page.evaluate((added) => document.body.insertAdjacentHTML('beforeend', added), html);
  });
}

/** Until a frame has been drawn, after which what is in the page is there for a screen reader. */
const drawn = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve))));

// What the listener that the tests below hear with is to call missed, what it is not to hear, and what it is not to lose.
// Each shape starts in a part of the page that has been drawn, and what comes in it comes in one task unless it says.
const REGION = '<p role="status"></p>';
const BUSY = '<div aria-busy="true"><p role="status"></p></div>';
/** What it is, what the part of the page holds first, what then comes in it, and how that is to be noted, if at all. */
type Shape = readonly [string, string, (planted: Element) => unknown, 'said' | 'missed' | null];
const SHAPES: readonly Shape[] = [
  [
    'a status region that arrives with its words in it',
    '',
    (planted: Element) => {
      planted.innerHTML = '<p role="status">Planted</p>';
    },
    'missed',
  ],
  [
    'words that come in a part marked as busy',
    BUSY,
    (planted: Element) => {
      planted.querySelector('[role="status"]')!.textContent = 'Planted';
    },
    'missed',
  ],
  [
    'words that come to a region that was there',
    REGION,
    (planted: Element) => {
      planted.querySelector('[role="status"]')!.textContent = 'Planted';
    },
    'said',
  ],
  [
    'a status region put in empty and filled a moment later in the same task',
    '',
    async (planted: Element) => {
      const region = document.createElement('p');
      region.setAttribute('role', 'status');
      planted.append(region);
      for (let turn = 0; turn < 3; turn++) await Promise.resolve();
      region.textContent = 'Planted';
    },
    'missed',
  ],
  [
    'words that are made a status region a moment later in the same task',
    '',
    async (planted: Element) => {
      const words = document.createElement('p');
      words.textContent = 'Planted';
      planted.append(words);
      for (let turn = 0; turn < 3; turn++) await Promise.resolve();
      words.setAttribute('role', 'status');
    },
    'missed',
  ],
  [
    'a status region put in empty and filled in the next task, with no frame drawn between,',
    '',
    async (planted: Element) => {
      // A browser may draw a frame between any two tasks. Where it does, the empty region goes again and is put in anew.
      for (let turn = 0; turn < 20; turn++) {
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)));
        let frames = 0;
        requestAnimationFrame(() => frames++);
        const region = document.createElement('p');
        region.setAttribute('role', 'status');
        planted.append(region);
        await new Promise((resolve) => setTimeout(resolve));
        if (frames === 0) {
          region.textContent = 'Planted';
          return;
        }
        region.remove();
      }
      throw new Error('A frame was drawn between the two tasks every time.');
    },
    'missed',
  ],
  [
    'words that go again with their region in the task they came in',
    REGION,
    async (planted: Element) => {
      const region = planted.querySelector('[role="status"]')!;
      region.textContent = 'Planted';
      for (let turn = 0; turn < 3; turn++) await Promise.resolve();
      region.remove();
    },
    null,
  ],
  [
    'words that are taken back in the task they came in',
    REGION,
    async (planted: Element) => {
      const region = planted.querySelector('[role="status"]')!;
      region.textContent = 'Planted';
      for (let turn = 0; turn < 3; turn++) await Promise.resolve();
      region.textContent = '';
    },
    null,
  ],
  [
    "a status region put in by a task and filled by the page's frame callback in the next frame",
    '',
    async (planted: Element) => {
      const region = document.createElement('p');
      region.setAttribute('role', 'status');
      planted.append(region);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => {
          region.textContent = 'Planted';
          resolve();
        }),
      );
    },
    'missed',
  ],
  [
    "a status region put in by the page's frame callback and filled in a task after that frame",
    '',
    async (planted: Element) => {
      const region = await new Promise<Element>((resolve) =>
        requestAnimationFrame(() => {
          const put = document.createElement('p');
          put.setAttribute('role', 'status');
          planted.append(put);
          setTimeout(() => resolve(put));
        }),
      );
      region.textContent = 'Planted';
    },
    'said',
  ],
];
for (const [what, before, comes, how] of SHAPES) {
  test(how === null ? `the listener does not hear ${what}` : `the listener notes ${what} as ${how}`, async ({ page }) => {
    const news = await listen(page);
    await page.goto('/about/');
    await page.evaluate((html) => document.body.insertAdjacentHTML('beforeend', `<section id="planted">${html}</section>`), before);
    await drawn(page);
    await news();
    await page.locator('#planted').evaluate(comes);
    expect(await news()).toEqual(how === null ? [] : [{ words: 'Planted', how }]);
  });
}

test('the listener hears words that go again with their region in a later task', async ({ page }) => {
  const news = await listen(page);
  await page.goto('/about/');
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<p id="planted" role="status"></p>'));
  await drawn(page);
  await news();
  await page.evaluate(async () => {
    // As a panel that spoke goes a moment later, which may be before the next frame is drawn.
    const region = document.querySelector('#planted')!;
    region.textContent = 'Planted';
    await new Promise((resolve) => setTimeout(resolve, 50));
    region.remove();
  });
  expect(await news()).toEqual([{ words: 'Planted', how: 'said' }]);
});

test('Batch Replace says that it reads, what it found and what it made, once each', async ({ page }) => {
  const news = await listen(page);
  await openTool(page, '/batch-replace/');
  expect(await news()).toEqual([]);

  await trySample(page).click();
  await expect(workspace(page)).toBeVisible();
  await still(page);
  expect(await news()).toEqual([{ words: 'Opening 3 files', how: 'said' }]);

  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(page.getByRole('button', { name: 'Replace and download' })).toBeEnabled();
  await still(page);
  const found = await news();
  expectNothingAmiss(found);
  expect(words(found).filter((each) => each === '23 matches in all 3 files')).toHaveLength(1);

  await page.getByRole('button', { name: 'Replace and download' }).click();
  await expect(page.getByText('updated-files.zip was downloaded')).toBeVisible();
  await still(page);
  const made = await news();
  expectNothingAmiss(made);
  expect(words(made).filter((each) => each.startsWith('updated-files.zip was downloaded'))).toHaveLength(1);
});

test('Access to Excel says which file it reads, why one did not open, and what it made', async ({ page }) => {
  const news = await listen(page);
  await openTool(page, '/access-to-excel/');
  await choose(page, chooseButton(page), madeUp('budget.xlsx', 'not a database'));
  await expect(page.getByRole('alert')).toBeVisible();
  const refused = await news();
  expectNothingAmiss(refused);
  expect(refused.filter(({ how }) => how === 'alert')).toHaveLength(1);
  expect(words(refused).at(-1)).toContain('budget.xlsx is not an Access database.');

  await choose(page, chooseButton(page), fixture('access/every-type.accdb'));
  await expect(workspace(page)).toBeVisible();
  await still(page);
  const read = await news();
  expectNothingAmiss(read);
  expect(words(read).filter((each) => each === 'Opening every-type.accdb')).toHaveLength(1);

  await page.getByRole('button', { name: /^Download/ }).click();
  await expect(page.getByText(/ was downloaded$/)).toBeVisible();
  await still(page);
  const made = await news();
  expectNothingAmiss(made);
  expect(words(made).filter((each) => each.includes('was downloaded'))).toHaveLength(1);
});

test('the Mailbox Converter reads out what a search comes to and not how it gets there', async ({ page }) => {
  const news = await listen(page);
  await openTool(page, '/olm-converter/');
  const archive = await (await manyMessagesOlm(3000)).arrayBuffer();
  await choose(page, chooseButton(page), madeUp('Large.olm', new Uint8Array(archive)));
  await expect(workspace(page)).toBeVisible();
  await still(page);
  const read = await news();
  expectNothingAmiss(read, /^3,000 messages$/);
  expect(words(read).filter((each) => each === 'Opening Large.olm')).toHaveLength(1);

  await page.getByRole('searchbox').fill('Invoice 1001');
  await expect(page.locator('.mail-list-status')).toHaveText('1 of 3,000 messages matches');
  await page.getByRole('grid').locator('[data-row="0"]').click();
  await expect(page.locator('.mail-article')).toBeVisible();
  const found = await news();
  expectNothingAmiss(found);
  expect(words(found)).toEqual(['1 of 3,000 messages matches', 'The message is open.']);

  await page.getByRole('searchbox').fill('');
  await page.getByRole('button', { name: 'Whole mailbox' }).or(page.getByRole('button', { name: 'All messages' })).click();
  await page.getByRole('button', { name: /^Download the first/ }).click();
  await expect(page.getByText(/ was downloaded$/)).toBeVisible();
  await still(page);
  const made = await news();
  expectNothingAmiss(made);
  expect(words(made).filter((each) => each.includes('was downloaded'))).toHaveLength(1);
});

test('the Schedule Viewer says how many activities a search leaves, and that another file is open', async ({ page }) => {
  const news = await listen(page);
  await openSample(page, '/xer-viewer/');
  expect(await news()).toEqual([{ words: 'Opening Sample schedule.xer', how: 'said' }]);

  await page.getByLabel('Activity ID or name').fill('nothing like this');
  await expect(page.getByRole('heading', { name: 'No activity matches' })).toBeVisible();
  const searched = await news();
  expectNothingAmiss(searched);
  expect(words(searched)).toEqual([expect.stringMatching(/^Showing 0 of \d+ activities\.$/)]);

  await choose(page, page.getByRole('button', { name: 'Open another file' }), fixture('xer/synthetic.xer'));
  await expect(page.locator('.workspace-title select')).toBeVisible();
  await expect.poll(async () => words(await news())).toContain('synthetic.xer is open.');

  // A newer copy of it has the same name, and is another file all the same.
  await choose(page, page.getByRole('button', { name: 'Open another file' }), fixture('xer/synthetic.xer'));
  await expect.poll(async () => words(await news())).toContain('synthetic.xer is open.');
  // One that does not open is said to be the trouble, and the open one is not announced again.
  await choose(page, page.getByRole('button', { name: 'Open another file' }), madeUp('plan.zip', 'PK'));
  await expect(page.getByRole('alert')).toContainText('plan.zip is a ZIP file.');
  expect(words(await news()).filter((each) => each.endsWith('is open.'))).toEqual([]);
});

test('PayslipSplit says what it made, and reads out no count of pages', async ({ page }) => {
  const news = await listen(page);
  await openSample(page, '/payslip-splitter/');
  const split = page.getByRole('button', { name: 'Split and download' });
  await expect(split).toBeEnabled();
  await split.click();
  await expect(page.getByText(/ was downloaded$/)).toBeVisible();
  await still(page);
  const said = words(await news());
  expect(said.filter((each) => COUNTING.test(each) || /\d+ of \d+ pages?/.test(each))).toEqual([]);
  expect(said.filter((each) => each.includes('was downloaded'))).toHaveLength(1);
});

test('the licence dialog says what became of a key', async ({ page }) => {
  const news = await listen(page);
  await page.goto('/', { waitUntil: 'networkidle' });
  await page.getByRole('banner').getByRole('button', { name: 'Licence key', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill('ODT1.this-is-not-a-key');
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect.poll(async () => words(await news()).join(' ')).toContain('This is not a whole licence key.');

  await dialog.getByRole('textbox').fill(await mintTestLicence(['all'], 'month'));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  const accepted = await news();
  expectNothingAmiss(accepted);
  expect(words(accepted)).toEqual([expect.stringMatching(/^Key accepted Your one-month plan/)]);
});

test('the privacy page puts its question and says what was removed, once each', async ({ page }) => {
  const news = await listen(page);
  await page.goto('/privacy/', { waitUntil: 'networkidle' });
  await page.evaluate(() => localStorage.setItem('odt.currency', 'INR'));
  await page.reload({ waitUntil: 'networkidle' });
  await news();
  const foot = page.locator('.saved-foot');
  await page.getByRole('button', { name: 'Remove all of it' }).click();
  await expect(foot.getByRole('button', { name: 'Keep' })).toBeVisible();
  const asked = await news();
  expectNothingAmiss(asked);
  expect(words(asked)).toEqual([expect.stringMatching(/^Remove all of it from this browser\? This removes the currency you chose\./)]);

  await foot.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(foot.getByText('Removed: the currency you chose.')).toBeVisible();
  const done = await news();
  expectNothingAmiss(done);
  expect(words(done)).toEqual([expect.stringMatching(/^Nothing is saved in this browser now Removed: the currency you chose\./)]);
});

/**
 * Has the job `method` of a tool's engine fail, as one would that gave up at its work: the page asks by a
 * message, and the answer to it is made an error.
 */
async function failJob(page: Page, method: string): Promise<void> {
  await page.addInitScript((failing) => {
    const asked = new WeakMap<Worker, Set<number>>();
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (this: Worker, message: unknown, ...rest: unknown[]) {
      const { id, method } = message as { id: number; method?: string };
      if (method === failing) asked.set(this, (asked.get(this) ?? new Set()).add(id));
      Reflect.apply(post, this, [message, ...rest]);
    };
    const listen = Worker.prototype.addEventListener;
    Worker.prototype.addEventListener = function (this: Worker, type: string, listener: EventListenerOrEventListenerObject) {
      listen.call(this, type, (event) => {
        const reply = event instanceof MessageEvent ? (event.data as { id: number; type: string }) : undefined;
        if (reply?.type === 'result' && asked.get(this)?.has(reply.id)) {
          Object.assign(reply, { type: 'error', error: { name: 'Error', message: 'Made to fail by the test.' } });
        }
        if (typeof listener === 'function') listener(event);
      });
    };
  }, method);
}

/** Each tool with a job that fails: what makes it fail, and the way to it from the tool's sample. */
const FAILING: readonly { tool: string; path: string; arrange: (page: Page) => Promise<void>; job: (page: Page) => Promise<void> }[] = [
  {
    tool: 'Batch Replace',
    path: '/batch-replace/',
    // The folder that is picked for the files cannot be had. The ZIP was made, and is said to have been.
    arrange: async (page) => {
      await page.addInitScript(() => {
        Object.defineProperty(window, 'showDirectoryPicker', {
          value: () => Promise.reject(new Error('Made to fail by the test.')),
        });
      });
    },
    job: async (page) => {
      await page.getByRole('button', { name: 'Preview changes' }).click();
      await page.getByRole('button', { name: 'Replace and download' }).click();
      await page.getByRole('button', { name: 'Save to a folder' }).click();
    },
  },
  {
    tool: 'Access to Excel',
    path: '/access-to-excel/',
    arrange: (page) => failJob(page, 'exportTables'),
    job: (page) => page.getByRole('complementary').getByRole('button', { name: /^Download/ }).click(),
  },
  {
    tool: 'the Mailbox Converter',
    path: '/olm-converter/',
    arrange: (page) => failJob(page, 'exportMail'),
    job: (page) => page.getByRole('complementary').getByRole('button', { name: /^Download/ }).click(),
  },
  {
    tool: 'the Schedule Viewer',
    path: '/xer-viewer/',
    arrange: async (page) => {
      // The export is a paid one.
      await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all'], 'month'));
      await failJob(page, 'exportWorkbook');
    },
    job: (page) => page.getByRole('button', { name: 'Download Excel workbook' }).click(),
  },
  {
    tool: 'PayslipSplit',
    path: '/payslip-splitter/',
    arrange: (page) => failJob(page, 'build'),
    job: (page) => page.getByRole('button', { name: 'Split and download' }).click(),
  },
];

for (const { tool, path, arrange, job } of FAILING) {
  test(`a job that failed is said once, as an alert: ${tool}`, async ({ page }) => {
    const news = await listen(page);
    await arrange(page);
    await openSample(page, path);
    await job(page);
    const alert = page.getByRole('alert');
    await expect(alert).toBeVisible();
    await still(page);
    const title = await alert.locator('.notice-title').innerText();
    expect((await news()).filter((each) => each.words.includes(title))).toEqual([{ words: expect.any(String), how: 'alert' }]);
  });
}
