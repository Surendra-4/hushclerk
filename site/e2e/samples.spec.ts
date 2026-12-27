import { fileURLToPath } from 'node:url';
import type { FileChooser, Locator, Page } from '@playwright/test';
import { toolPages } from '../src/config/tools';
import { SAMPLE_NOT_FETCHED, sampleUrl } from '../src/ui/sample';
import { addMore } from './helpers/payslip-job';
import { expect, test } from './helpers/test';

/**
 * The sample button in the opening panel of every tool. The files are opened by their engines in
 * src/tools/samples.test.ts; here it is the way from the button to the workspace.
 */

/** What each tool shows of its sample, by the path of the page. A page that is not listed is tried all the same. */
const SHOWN: Readonly<Record<string, readonly string[]>> = {
  '/batch-replace/': ['3 files', 'Sample agreement.docx', 'Sample presentation.pptx', 'Sample price list.xlsx'],
  '/access-to-excel/': ['Sample database.mdb', '3 tables', 'Nova Technologies'],
  '/olm-converter/': ['Sample mailbox.olm', 'Order 1042'],
  '/mbox-viewer/': ['Sample mailbox.mbox', 'Order 1042'],
  '/mbox-to-pdf/': ['Sample mailbox.mbox', 'Order 1042'],
  '/msg-to-pdf/': ['3 files', 'Order 1042', 'New delivery'],
  '/xer-viewer/': ['Depot extension', 'Survey the site'],
  '/payslip-splitter/': ['Sample payroll.pdf', 'Sample employee list.xlsx', '6 payslips found for 6 employees.'],
};

const isSampleUrl = ({ pathname }: URL): boolean => pathname.startsWith(sampleUrl(''));
const isSample = (url: string): boolean => isSampleUrl(new URL(url));

const trySample = (page: Page) => page.getByRole('button', { name: /^Try (a )?sample/ });

/** Lets no sample through, and nothing else: with the whole network off, a tool that is still loading fails as well. */
async function refuseSamples(page: Page): Promise<void> {
  await page.route(isSampleUrl, (route) => route.abort());
}

/** Holds every sample back until the function it returns is called. */
async function holdSamples(page: Page): Promise<() => void> {
  let release = (): void => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(isSampleUrl, async (route) => {
    await held;
    // The page may have given the request up by then, which some browsers report as an error.
    await route.continue().catch(() => {});
  });
  return release;
}

/** Presses what opens the file dialog and picks `files` in it. */
async function choose(page: Page, opener: Locator, files: Parameters<FileChooser['setFiles']>[0]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(files);
}

const fixture = (path: string): string => fileURLToPath(new URL(`./fixtures/${path}`, import.meta.url));

/** Loads the page and waits until the tool has taken over from the page as the server drew it. */
async function openTool(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

for (const { path } of toolPages) {
  test(`${path} opens its sample at one press, and asks for nothing before it`, async ({ page, requests }) => {
    await openTool(page, path);
    // Looking at the button, by mouse or by keyboard, is not asking.
    await trySample(page).hover();
    await trySample(page).focus();
    await page.waitForTimeout(300);
    expect(requests.filter(isSample)).toEqual([]);

    await trySample(page).click();
    const workspace = page.locator('.workspace');
    await expect(workspace).toBeVisible();
    for (const text of SHOWN[path] ?? []) await expect(workspace.getByText(text).first()).toBeVisible();

    // Once a file is open the way to add more offers no sample.
    await expect(trySample(page)).toHaveCount(0);
    const asked = requests.filter(isSample);
    expect(asked).not.toEqual([]);
    expect(new Set(asked).size).toBe(asked.length);
  });

  test(`${path} says when its sample cannot be fetched, and takes another try`, async ({ page }) => {
    await openTool(page, path);
    await refuseSamples(page);
    await trySample(page).click();
    await expect(page.getByRole('alert')).toContainText(SAMPLE_NOT_FETCHED.message);
    await expect(trySample(page)).toBeFocused();

    // Asking again takes the notice away until there is something new to say.
    await page.unroute(isSampleUrl);
    const release = await holdSamples(page);
    await trySample(page).click();
    await expect(page.getByText('Fetching the sample')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    release();
    await expect(page.locator('.workspace')).toBeVisible();
  });
}

for (const [what, answer] of [
  ['an error', { status: 404, contentType: 'text/plain', body: 'Not found' }],
  ['a web page, as the sign-in page of a public network is', { status: 200, contentType: 'text/html; charset=utf-8', body: '<title>Sign in</title>' }],
] as const) {
  test(`${what} in place of a sample file is not opened as one`, async ({ page }) => {
    await openTool(page, '/batch-replace/');
    // One file of the three is enough.
    await page.route((url) => url.pathname === sampleUrl('Sample presentation.pptx'), (route) => route.fulfill(answer));
    await trySample(page).click();
    await expect(page.getByRole('alert')).toContainText(SAMPLE_NOT_FETCHED.message);
    await expect(page.locator('.workspace')).toHaveCount(0);
  });
}

test('with the network off the sample is not to be had, and a file from the computer still opens', async ({ page, context }) => {
  // The page has gone quiet and the engine has its script: see the tests of each tool with the network off.
  const engine = page.waitForResponse((response) => /xer\.worker[^/]*\.js$/.test(response.url()));
  await openTool(page, '/xer-viewer/');
  await (await engine).finished();
  await context.setOffline(true);
  await trySample(page).click();
  await expect(page.getByRole('alert')).toContainText(SAMPLE_NOT_FETCHED.message);

  await choose(page, page.getByRole('button', { name: 'Choose a file' }), fixture('xer/synthetic.xer'));
  await expect(page.locator('.workspace')).toBeVisible();
});

test('a sample that is slow to come can be given up, and does not open when it comes after all', async ({ page }) => {
  await openTool(page, '/xer-viewer/');
  const release = await holdSamples(page);
  await trySample(page).press('Enter');
  const panel = page.locator('.dropzone');
  await expect(panel).toHaveAttribute('aria-busy', 'true');
  await expect(panel).toContainText('Fetching the sample');
  await expect(panel).toContainText('Sample schedule.xer');
  // The button that was pressed is gone, and "Cancel" has the focus in its place.
  await expect(page.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(trySample(page)).toBeFocused();

  release();
  // Longer than a file of this size takes to come and be read.
  await page.waitForTimeout(1500);
  await expect(page.locator('.workspace')).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);

  await page.unroute(isSampleUrl);
  await trySample(page).click();
  await expect(page.locator('.workspace')).toBeVisible();
});

test('a notice about the sample goes when the visitor adds files of their own', async ({ page }) => {
  await openTool(page, '/batch-replace/');
  await refuseSamples(page);
  await trySample(page).click();
  await expect(page.getByRole('alert')).toContainText(SAMPLE_NOT_FETCHED.message);

  await choose(page, page.getByRole('button', { name: 'Choose files' }), fixture('replace/Company files/Letters/Offer letter.docx'));
  await expect(page.locator('.workspace')).toBeVisible();
  await expect(page.getByText(SAMPLE_NOT_FETCHED.message)).toHaveCount(0);
  // Their files are not the sample's: the list of changes stays empty.
  await expect(page.getByLabel('Find', { exact: true })).toHaveValue('');
});

test.describe('the changes that come with the sample files of Batch Replace', () => {
  const find = (page: Page) => page.getByLabel('Find', { exact: true });
  const replacement = (page: Page) => page.getByLabel('Replace with', { exact: true });

  test('fill an empty list, find something in every file, and are not there on the next visit', async ({ page }) => {
    await openTool(page, '/batch-replace/');
    await trySample(page).click();
    await expect(find(page)).toHaveCount(3);
    await expect(find(page).nth(0)).toHaveValue('Acme Pvt Ltd');
    await expect(replacement(page).nth(0)).toHaveValue('Nova Technologies');
    await expect(find(page).nth(1)).toHaveValue('FY 2025-26');
    await expect(replacement(page).nth(1)).toHaveValue('FY 2026-27');
    await expect(find(page).nth(2)).toHaveValue('');

    await page.getByRole('button', { name: 'Preview changes' }).click();
    await expect(page.getByText('23 matches in all 3 files', { exact: true })).toBeVisible();

    // They came with the sample files and go with them.
    await page.getByRole('button', { name: 'Start over' }).click();
    await choose(page, page.getByRole('button', { name: 'Choose files' }), fixture('replace/Company files/Letters/Offer letter.docx'));
    await expect(find(page)).toHaveCount(1);
    await expect(find(page)).toHaveValue('');

    await openTool(page, '/batch-replace/');
    await trySample(page).click();
    await expect(find(page)).toHaveCount(3);
    await openTool(page, '/batch-replace/');
    expect(await page.evaluate(() => localStorage.getItem('odt.replace.settings'))).not.toContain('Acme');
  });

  test('leave a list alone that the visitor has, and are remembered once the visitor has changed them', async ({ page }) => {
    await openTool(page, '/batch-replace/');
    await trySample(page).click();
    await replacement(page).nth(0).fill('Nova Technologies Ltd');

    // The one that was changed is the visitor's own now, and the other is not.
    await openTool(page, '/batch-replace/');
    await trySample(page).click();
    await expect(find(page)).toHaveCount(2);
    await expect(find(page).nth(0)).toHaveValue('Acme Pvt Ltd');
    await expect(replacement(page).nth(0)).toHaveValue('Nova Technologies Ltd');
    await expect(find(page).nth(1)).toHaveValue('');
  });
});

test.describe('the visitor’s own files after the sample', () => {
  const OWN = fixture('replace/Company files/Letters/Offer letter.docx');
  const find = (page: Page) => page.getByLabel('Find', { exact: true });

  test('take the place of the sample files in Batch Replace, and are not held for a licence', async ({ page }) => {
    await openTool(page, '/batch-replace/');
    await trySample(page).click();
    await expect(find(page)).toHaveCount(3);
    // One of the two changes is made the visitor's own; a switch on the other does not make it so.
    await page.getByLabel('Replace with', { exact: true }).nth(0).fill('Nova Technologies Ltd');
    await page.getByRole('button', { name: 'Match case' }).nth(1).click();
    await page.getByRole('button', { name: 'Preview changes' }).click();
    await expect(page.getByText(/^\d+ matches in all 3 files$/)).toBeVisible();

    await page.getByRole('button', { name: 'Add more' }).click();
    await choose(page, page.getByRole('menuitem', { name: 'Files' }), OWN);
    await expect(page.getByRole('heading', { name: '1 file', exact: true })).toBeVisible();
    await expect(page.locator('.workspace').getByText('Sample agreement.docx')).toHaveCount(0);
    await expect(find(page)).toHaveCount(2);
    await expect(find(page).nth(0)).toHaveValue('Acme Pvt Ltd');
    await expect(find(page).nth(1)).toHaveValue('');

    // The one file is changed, with no word of a plan.
    await page.getByRole('button', { name: 'Preview changes' }).click();
    const replace = page.getByRole('button', { name: 'Replace and download' });
    const downloading = page.waitForEvent('download');
    await replace.click();
    await downloading;
    await expect(page.locator('.unlock')).toHaveCount(0);

    // A file dropped on the page does the same, and more of the visitor's own are added to the first.
    await page.getByRole('button', { name: 'Start over' }).click();
    await trySample(page).click();
    // The panel that says the sample is on its way is headed "3 files" too.
    await expect(page.locator('.workspace').getByRole('heading', { name: '3 files', exact: true })).toBeVisible();
    for (const [name, count] of [['Minutes.docx', '1 file'], ['Notice.docx', '2 files']] as const) {
      const dropped = await page.evaluateHandle((fileName) => {
        const data = new DataTransfer();
        data.items.add(new File(['a letter'], fileName));
        return data;
      }, name);
      await page.dispatchEvent('body', 'drop', { dataTransfer: dropped });
      await expect(page.getByRole('heading', { name: count, exact: true })).toBeVisible();
    }
  });

  test('wait for “Find payslips” to be pressed, however the sample ended', async ({ page }) => {
    await openTool(page, '/payslip-splitter/');
    // The sample's PDF comes, and is not one: its payslips are never found.
    await page.route(
      (url) => url.pathname === sampleUrl('Sample payroll.pdf'),
      (route) => route.fulfill({ contentType: 'application/pdf', body: 'cut short' }),
    );
    await trySample(page).click();
    await expect(page.getByText('Sample payroll.pdf is not a PDF.')).toBeVisible();

    const find = page.getByRole('button', { name: 'Find payslips' });
    const notFound = async (): Promise<void> => {
      await expect(find).toBeEnabled();
      // Longer than it takes for a search that nobody asked for to begin.
      await page.waitForTimeout(1000);
      await expect(find).toBeEnabled();
      await expect(page.getByText(/payslips? found for/)).toHaveCount(0);
    };
    // The visitor's own payroll ends the sample, its list with it: the list is asked for.
    await addMore(page, fixture('payslip/payroll.pdf'));
    const listStep = page.getByRole('region', { name: 'Employee list' });
    await expect(listStep.getByRole('button', { name: 'Choose a file' })).toBeVisible();
    await expect(page.getByText('Sample employee list.xlsx')).toHaveCount(0);
    await expect(find).toBeDisabled();
    // And with both files the visitor's own.
    await choose(page, listStep.getByRole('button', { name: 'Choose a file' }), fixture('payslip/employees.xlsx'));
    await expect(page.getByText('12 employees read from this list.')).toBeVisible();
    await notFound();
  });
});

test('PayslipSplit shows the split it found and its settings whole', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTool(page, '/payslip-splitter/');
  await trySample(page).click();
  await expect(page.getByText('6 payslips found for 6 employees.')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('heading', { name: 'File names' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeInViewport({ ratio: 1 });
});

test.describe('on the narrowest phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('the notice that a sample did not come is in view, whichever button the visitor had scrolled to', async ({ page }) => {
    await openTool(page, '/batch-replace/');
    await refuseSamples(page);
    await trySample(page).click();
    await expect(page.getByText(SAMPLE_NOT_FETCHED.message)).toBeInViewport({ ratio: 1 });
    await expect(trySample(page)).toBeFocused();
  });

  test('the split that PayslipSplit found starts at the top of the window', async ({ page }) => {
    await openTool(page, '/payslip-splitter/');
    await trySample(page).click();
    await expect(page.getByText('6 payslips found for 6 employees.')).toBeVisible();
    const top = (): Promise<number> => page.locator('#payslip-check').evaluate((step) => Math.round(step.getBoundingClientRect().top));
    await expect.poll(top).toBe(16);
  });

  test('the panel keeps its height while the sample is on its way', async ({ page }) => {
    await openTool(page, '/batch-replace/');
    const height = (): Promise<number> => page.locator('.dropzone').evaluate((panel) => (panel as HTMLElement).offsetHeight);
    const before = await height();
    const release = await holdSamples(page);
    await trySample(page).click();
    await expect(page.getByText('Fetching the sample')).toBeVisible();
    expect(await height()).toBe(before);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(trySample(page)).toBeVisible();
    expect(await height()).toBe(before);
    release();
  });

  for (const { path } of toolPages) {
    test(`${path} has room for the sample button in its panel, and for the sample in its workspace`, async ({ page }) => {
      const sideways = (): Promise<number> =>
        page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      await openTool(page, path);
      const panel = await page.locator('.dropzone').boundingBox();
      const button = await trySample(page).boundingBox();
      if (panel === null || button === null) throw new Error('The panel or its button is not drawn');
      // Inside the dashed line, which runs 14px from the edge.
      expect(button.x).toBeGreaterThanOrEqual(panel.x + 14);
      expect(button.x + button.width).toBeLessThanOrEqual(panel.x + panel.width - 14);
      expect(button.y + button.height).toBeLessThanOrEqual(panel.y + panel.height - 14);
      expect(button.height).toBeGreaterThanOrEqual(32);
      expect(await sideways()).toBe(0);

      await trySample(page).click();
      await expect(page.locator('.workspace')).toBeVisible();
      expect(await sideways()).toBe(0);
    });
  }
});
