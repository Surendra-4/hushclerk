import { readFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { drop } from './helpers/drop';
import {
  addMore,
  allRead,
  choose,
  chooseFiles,
  IYER,
  LAKSHMI,
  listOf,
  NARAYANAN,
  openTool,
  payrollOf,
  pdf,
  pdfStep,
  PEOPLE,
  PRIYA,
  RAMESH,
  staffOf,
} from './helpers/payslip-job';
import { listen } from './helpers/said';
import type { Said } from './helpers/said';
import { expect, test } from './helpers/test';
import { still } from './helpers/tool-page';

/** What a visitor of PayslipSplit hears who does not see the page, and where the keys go on when a pressed button is gone. */

const words = (said: readonly Said[]): string[] => said.map((each) => each.words);

const findButton = (page: Page): Locator => page.getByRole('button', { name: 'Find payslips' });
const splitButton = (page: Page): Locator => page.getByRole('button', { name: 'Split and download' });
/** A PDF of pictures of pages, with no text in it. */
const SCANNED = readFileSync(fileURLToPath(new URL('./fixtures/payslip/scanned.pdf', import.meta.url)));

test('a job of several PDFs says what it reads, what it found and what it made, once each', async ({ page }) => {
  const news = await listen(page);
  await openTool(page);
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('employees.csv is the employee list, which comes second.')).toBeVisible();
  const first = await news();
  expect(first).toEqual([{ words: expect.stringMatching(/^employees\.csv is the employee list, which comes second\./), how: 'said' }]);

  await choose(page, chooseFiles(page), [LAKSHMI, PRIYA, pdf('Cut short.pdf', Buffer.alloc(0))]);
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  await still(page);
  const read = await news();
  expect(read.filter(({ how }) => how !== 'said')).toEqual([]);
  const told = words(read);
  expect(told.filter((each, index) => told.indexOf(each) !== index)).toEqual([]);
  expect(told).toContain('2 PDFs were read: 2 pages.');
  expect(told).toContain('5 employees read from this list.');
  expect(told.filter((each) => each.includes('Cut short.pdf is empty.'))).toEqual([
    expect.stringContaining('The job goes on with the 2 PDFs that can be used.'),
  ]);

  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeEnabled();
  await still(page);
  const found = await news();
  expect(found.filter(({ how }) => how !== 'said')).toEqual([]);
  expect(words(found).filter((each) => each === '2 payslips found for 5 employees. 3 employees have no page.')).toHaveLength(1);
});

test('that PDFs are being read is said, in a place that was there before they were chosen', async ({ page }) => {
  const news = await listen(page);
  // The engine answers a second late, so that the PDFs are still being read by the time the words are listened for.
  await page.addInitScript(() => {
    const hear = Worker.prototype.addEventListener;
    Worker.prototype.addEventListener = function (this: Worker, type: string, listener: EventListenerOrEventListenerObject) {
      hear.call(this, type, (event) => {
        setTimeout(() => {
          if (typeof listener === 'function') listener(event);
        }, 1000);
      });
    };
  });
  await openTool(page);
  // A place that comes with the words, or with the step, may be passed over by a screen reader.
  await page.evaluate(() => {
    for (const region of document.querySelectorAll('[role="status"], [aria-live]')) region.setAttribute('data-was-there', '');
  });
  await news();
  await choose(page, chooseFiles(page), [LAKSHMI, PRIYA]);
  await expect(page.locator('[data-was-there]').filter({ hasText: /^Reading the PDFs$/ })).toHaveCount(1);
  await allRead(page);
  const read = await news();
  expect(read.filter((each) => each.words.startsWith('Reading the PDF'))).toEqual([{ words: 'Reading the PDFs', how: 'said' }]);
  expect(words(read)).toContain('2 PDFs were read: 2 pages.');
});

test('PDFs that can none of them be used are an alert, and nothing says that they were read', async ({ page }) => {
  const news = await listen(page);
  await openTool(page);
  await choose(page, chooseFiles(page), [pdf('Cut short.pdf', Buffer.alloc(0)), pdf('letter.pdf', Buffer.from('Dear all'))]);
  await expect(page.getByRole('alert')).toHaveCount(2);
  const said = await news();
  expect(words(said.filter(({ how }) => how === 'alert')).map((each) => each.split('.pdf')[0]).sort()).toEqual(['Cut short', 'letter']);
  expect(words(said).filter((each) => /read: /.test(each))).toEqual([]);
});

test('a button that goes with what it was pressed for leaves the keys where the work goes on', async ({ page }) => {
  await openTool(page);
  const november = pdf('November.pdf', await payrollOf([staffOf(1)[0]], 'November 2026'));
  await choose(page, chooseFiles(page), [LAKSHMI, NARAYANAN, IYER, november, pdf('letter.pdf', Buffer.from('Dear all'))]);
  await drop(page, [listOf([['Lakshmi'], ['S. K. Iyer']], ['Name'])]);
  await expect(page.getByText('2 employees read from this list.')).toBeVisible();
  const step = pdfStep(page);

  await step.getByRole('button', { name: 'Keep only October 2026' }).press('Enter');
  await expect(step.getByText('1 file for another pay period was taken out of this job.')).toBeVisible();
  await expect(step.getByRole('button', { name: 'Leave it out' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(step.getByText('letter.pdf is not a PDF.')).toHaveCount(0);
  await expect(step.getByRole('button', { name: 'Add more' })).toBeFocused();

  await page.getByRole('button', { name: 'Find payslips' }).press('Enter');
  await expect(page.getByLabel('This page belongs to')).toBeFocused();
  await expect(page.getByText('Choose a row, read its page under the table, and decide.')).toBeVisible();
  await page.getByRole('button', { name: 'Leave all 2 out' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeFocused();
});

test('a notice of the first step is said when it comes, and not again with the next', async ({ page }) => {
  const news = await listen(page);
  await openTool(page);
  await choose(page, chooseFiles(page), [LAKSHMI, IYER, pdf('Cut short.pdf', Buffer.alloc(0))]);
  await expect(pdfStep(page).getByText('Cut short.pdf is empty.')).toBeVisible();
  await still(page);
  await news();

  await addMore(page, pdf('October.pdf', SCANNED));
  await expect(pdfStep(page).getByText('October.pdf is a scan.')).toBeVisible();
  await still(page);
  const withScan = words(await news());
  expect(withScan.filter((each) => each.includes('Cut short.pdf'))).toEqual([]);
  expect(withScan.filter((each) => each.includes('October.pdf is a scan.'))).toHaveLength(1);

  await addMore(page, LAKSHMI);
  await expect(pdfStep(page).getByText('Lakshmi.pdf was added more than once.')).toBeVisible();
  await still(page);
  const withCopy = words(await news());
  expect(withCopy.filter((each) => /Cut short\.pdf|is a scan/.test(each))).toEqual([]);
  expect(withCopy.filter((each) => each.includes('was added more than once'))).toHaveLength(1);
});

for (const others of [[], [LAKSHMI, IYER]]) {
  test(`that a file changed before the split is said once, in a job of ${others.length + 1}`, async ({ page }, testInfo) => {
    const news = await listen(page);
    const path = testInfo.outputPath(NARAYANAN.name);
    await writeFile(path, NARAYANAN.buffer);
    await openTool(page);
    await choose(page, chooseFiles(page), path);
    await allRead(page);
    if (others.length > 0) await addMore(page, others);
    await drop(page, [listOf(PEOPLE)]);
    await findButton(page).click();
    await expect(splitButton(page)).toBeEnabled();
    await still(page);
    await news();

    await writeFile(path, PRIYA.buffer);
    await splitButton(page).click();
    await expect(page.getByRole('complementary').getByText(/was changed, moved or deleted/)).toBeVisible();
    await expect(pdfStep(page).getByText(/was changed, moved or deleted/)).toBeVisible();
    await still(page);
    expect((await news()).filter((each) => each.words.includes('was changed, moved or deleted'))).toEqual([
      { words: expect.stringContaining('Nothing was downloaded.'), how: 'alert' },
    ]);
  });
}

test('after a split refused for the only PDF the keys go to what is said of it, and a typed pay period stays', async ({ page }, testInfo) => {
  const path = testInfo.outputPath(NARAYANAN.name);
  await writeFile(path, NARAYANAN.buffer);
  await openTool(page);
  await choose(page, chooseFiles(page), path);
  await drop(page, [listOf(PEOPLE)]);
  await findButton(page).click();
  await page.getByLabel('Pay period').fill('Bonus2026');
  await expect(splitButton(page)).toBeEnabled();
  await writeFile(path, PRIYA.buffer);
  await splitButton(page).press('Enter');

  await expect(pdfStep(page).locator('.notice', { hasText: 'was changed, moved or deleted after it was added.' })).toBeFocused();
  await expect(page.getByLabel('Pay period')).toHaveValue('Bonus2026');
  // From there the next stop of the keys is still in the tool.
  await page.keyboard.press('Tab');
  await expect(page.locator('.workspace :focus')).toHaveCount(1);

  await writeFile(path, NARAYANAN.buffer);
  await addMore(page, path);
  await allRead(page);
  await expect(page.getByLabel('Pay period')).toHaveValue('Bonus2026');
});

const TAKEN_OUT = ['Lakshmi.pdf', 'Lakshmi Narayanan.pdf', 'Priya Nair-Menon.pdf', 'Ramesh Kumar.pdf'];

/** Takes the first files out of a job of five with a key, each once the payslips were found: the keys go on to the next cross. */
async function crossByCross(page: Page, rounds: number): Promise<void> {
  await openTool(page);
  await choose(page, chooseFiles(page), [LAKSHMI, NARAYANAN, IYER, PRIYA, RAMESH]);
  await drop(page, [listOf(PEOPLE)]);
  const cross = (name: string): Locator => page.getByRole('button', { name: `Take ${name} out` });
  for (let round = 0; round < rounds; round++) {
    await findButton(page).click();
    await expect(splitButton(page)).toBeVisible();
    await cross(TAKEN_OUT[round]).press('Enter');
    await expect(findButton(page)).toBeVisible();
    await expect(cross(TAKEN_OUT[round + 1])).toBeFocused();
  }
}

test('a cross pressed with a key once the payslips were found leaves the keys with the next cross', async ({ page }) => {
  await crossByCross(page, 3);
});

test('the keys stay with the next cross where a frame comes late, as it can in Safari', async ({ page }) => {
  // What the side panel does once it is drawn then runs before the frame that moves the keys on. This rests on
  // Preact, which runs effects 35 ms after a render where no frame has come (preact/hooks): the 100 ms here
  // has to stay the longer of the two, or the test passes without having tried anything.
  await page.addInitScript(() => {
    const frame = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) => window.setTimeout(() => frame(callback), 100);
    // A frame given up is given up by the number it has here: by the browser's numbers it would be another one.
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
  });
  await crossByCross(page, 2);
});

test('a fault of the file names is said by its field with each change, and once by the line under the button', async ({ page }) => {
  const news = await listen(page);
  await openTool(page);
  await choose(page, chooseFiles(page), [LAKSHMI, IYER]);
  await drop(page, [listOf(PEOPLE)]);
  await findButton(page).click();
  await expect(splitButton(page)).toBeEnabled();
  await still(page);
  await news();

  const pattern = page.getByRole('textbox', { name: 'Pattern' });
  const fault = (field: string): string => `{${field}} is not a column of the list. Use one of the fields below.`;
  const under = 'Correct the file name pattern under File names.';
  await pattern.fill('{nam}.pdf');
  await expect(page.getByText(under, { exact: true })).toBeVisible();
  const first = words(await news());
  expect(first.filter((each) => each.includes('{nam}'))).toEqual([fault('nam')]);
  expect(first.filter((each) => each.includes('File names'))).toEqual([under]);

  await pattern.fill('{namx}.pdf');
  await expect(page.getByRole('alert')).toHaveText(fault('namx'));
  expect(await news()).toEqual([{ words: fault('namx'), how: 'alert' }]);
});

test('a list not used on the opening panel is said there, and not again when the steps open', async ({ page }) => {
  const news = await listen(page);
  await openTool(page);
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('employees.csv is the employee list, which comes second.')).toBeVisible();
  await still(page);
  await news();

  await drop(page, [listOf(PEOPLE, undefined, 'old.csv')]);
  await expect(page.getByText('old.csv was not used: employees.csv is still the employee list.')).toBeVisible();
  await choose(page, chooseFiles(page), [IYER, RAMESH]);
  await expect(page.locator('.workspace .payslip-unused')).toContainText('old.csv was not used');
  await still(page);
  // What stands there as a region is drawn is not read out, and counts as missed.
  const heard = (await news()).filter((each) => each.how !== 'missed' && each.words.includes('old.csv was not used'));
  expect(heard).toEqual([{ words: expect.any(String), how: 'said' }]);
});

test('a list that was not used is said once, where it comes', async ({ page }) => {
  const news = await listen(page);
  await openTool(page);
  await choose(page, chooseFiles(page), [IYER, RAMESH]);
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  await still(page);
  await news();

  await drop(page, [LAKSHMI, listOf(PEOPLE, undefined, 'old.csv')]);
  await expect(page.getByText('old.csv was not used: employees.csv is still the employee list.')).toBeVisible();
  await drop(page, [PRIYA]);
  await expect(pdfStep(page).getByText('4 PDFs', { exact: true })).toBeVisible();
  await still(page);
  expect((await news()).filter((each) => each.words.includes('old.csv was not used'))).toEqual([{ words: expect.any(String), how: 'said' }]);
});

