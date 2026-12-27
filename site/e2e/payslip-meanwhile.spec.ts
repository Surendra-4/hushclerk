import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openZip } from '@odt/zip';
import type { Download, Locator, Page } from '@playwright/test';
import { patience } from './helpers/patience';
import {
  addMore,
  allRead,
  choose,
  chooseFiles,
  drop,
  filesInJob,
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
  readingBar,
  staffOf,
} from './helpers/payslip-job';
import type { Upload } from './helpers/payslip-job';
import { expect, test } from './helpers/test';

/** What a visitor adds, takes out or presses while PayslipSplit is reading, finding or writing. */

const STALE = 'The PDFs or the list have changed since the payslips were found. Find them again.';
const STAFF = staffOf(400);
/** A PDF that takes a while to read, and to split. */
const long = async (name = 'Staff.pdf'): Promise<Upload> => pdf(name, await payrollOf(STAFF));

const findButton = (page: Page): Locator => page.getByRole('button', { name: 'Find payslips' });
const splitButton = (page: Page): Locator => page.getByRole('button', { name: 'Split and download' });
/** The bar of finding and of writing, in the panel beside the steps. */
const workBar = (page: Page): Locator => page.getByRole('complementary').getByRole('progressbar');

/** The ID that each payslip of a download prints, by the name of its file. */
async function printedIn(download: Download, dir: string): Promise<Record<string, string>> {
  const archive = await openZip(new Blob([await readFile(await download.path())]));
  await mkdir(dir, { recursive: true });
  const printed: Record<string, string> = {};
  for (const entry of archive.entries.filter(({ name }) => name.endsWith('.pdf'))) {
    const path = join(dir, entry.name);
    await writeFile(path, await archive.read(entry));
    const words = new Set(execFileSync('pdftotext', ['-layout', path, '-'], { encoding: 'utf8' }).split(/\s+/));
    printed[entry.name] = PEOPLE.filter(([id]) => words.has(id)).map(([id]) => id).join(' and ');
  }
  return printed;
}

for (const [device, viewport] of [['a wide window', { width: 1440, height: 900 }], ['a phone', { width: 390, height: 780 }]] as const) {
  test.describe(`in ${device}`, () => {
    test.use({ viewport });

    test('the bar that shows the reading moves nothing that can be pressed', async ({ page }) => {
      await openTool(page);
      await choose(page, chooseFiles(page), [LAKSHMI, IYER, pdf('letter.pdf', Buffer.from('Dear Sir or Madam'))]);
      await allRead(page);
      const pressed = [
        page.getByRole('button', { name: 'Add more' }),
        page.getByRole('button', { name: 'Take Lakshmi.pdf out' }),
        pdfStep(page).getByRole('button', { name: 'Leave it out' }),
      ];
      const places = async (): Promise<number[][]> =>
        Promise.all(
          pressed.map((button) =>
            button.evaluate((drawn) => {
              const { left, top } = drawn.getBoundingClientRect();
              return [left + scrollX, top + scrollY].map(Math.round);
            }),
          ),
        );
      const idle = await places();

      await addMore(page, await long());
      await expect(readingBar(page)).toBeVisible();
      expect(await places()).toEqual(idle);
      // Pressed while the bar is there, and let go of when it is not.
      await pressed[2].hover();
      await page.mouse.down();
      await allRead(page);
      await page.mouse.up();
      expect((await places())[0]).toEqual(idle[0]);
    });
  });
}

test('the list dropped right after the first PDFs were chosen is not lost', async ({ page }) => {
  await openTool(page);
  await choose(page, chooseFiles(page), [LAKSHMI, NARAYANAN, IYER]);
  await drop(page, [listOf(PEOPLE)]);

  await expect(filesInJob(page)).toHaveCount(3);
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  await expect(page.getByText(/which comes second/)).toHaveCount(0);
  await expect(findButton(page)).toBeEnabled();
});

test('a list that comes before the first PDFs waits for them', async ({ page }) => {
  await openTool(page);
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('employees.csv is the employee list, which comes second.')).toBeVisible();
  await drop(page, [LAKSHMI, IYER]);

  await expect(filesInJob(page)).toHaveCount(2);
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  // Starting over lets go of both.
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(chooseFiles(page)).toBeVisible();
  await expect(page.getByText(/which comes second/)).toHaveCount(0);
});

test('files and a list that arrive while PDFs are read join them', async ({ page }) => {
  await openTool(page);
  await choose(page, chooseFiles(page), [await long(), RAMESH, NARAYANAN]);
  await expect(readingBar(page)).toBeVisible();
  await addMore(page, [LAKSHMI, IYER]);
  await drop(page, [listOf(PEOPLE)]);

  await allRead(page);
  await expect(filesInJob(page)).toHaveCount(5);
  await expect(pdfStep(page).getByText(/, 404 pages$/)).toBeVisible();
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  await expect(findButton(page)).toBeEnabled();
});

test('starting over while a PDF is read leaves nothing of it', async ({ page }) => {
  await openTool(page);
  await choose(page, chooseFiles(page), await long());
  await expect(readingBar(page)).toBeVisible();
  await page.getByRole('button', { name: 'Start over' }).click();
  await choose(page, chooseFiles(page), LAKSHMI);

  await allRead(page);
  await expect(pdfStep(page).getByText('Lakshmi.pdf', { exact: true })).toBeVisible();
  await expect(pdfStep(page).getByText(/, 1 page$/)).toBeVisible();
  // The worker answers for the new file, and for no other.
  await addMore(page, IYER);
  await expect(pdfStep(page).getByText(/, 2 pages$/)).toBeVisible();
});

test('a file taken out after the payslips were found has them found again, each still its owner’s', async ({ page }, testInfo) => {
  await openTool(page);
  await choose(page, chooseFiles(page), [RAMESH, NARAYANAN, LAKSHMI, IYER, PRIYA]);
  await drop(page, [listOf(PEOPLE)]);
  await findButton(page).click();
  await expect(page.getByText('5 payslips found for 5 employees.', { exact: true })).toBeVisible();
  await expect(splitButton(page)).toBeEnabled();

  // The first file of the job goes, and every page after it comes one earlier.
  await page.getByRole('button', { name: 'Take Lakshmi.pdf out' }).click();
  await expect(page.getByText(STALE)).toBeVisible();
  await expect(splitButton(page)).toHaveCount(0);
  // The same file added again is another file until its page has been looked at.
  await addMore(page, LAKSHMI);
  await expect(filesInJob(page)).toHaveCount(5);
  await expect(splitButton(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Take Lakshmi.pdf out' }).click();

  await findButton(page).click();
  await expect(page.getByText('4 payslips found for 5 employees. 1 employee has no page.', { exact: true })).toBeVisible();
  // A file that cannot be used changes nothing about the job.
  await addMore(page, pdf('letter.pdf', Buffer.from('Dear Sir or Madam')));
  await expect(page.getByText('letter.pdf is not a PDF.')).toBeVisible();
  await expect(page.getByText(STALE)).toHaveCount(0);
  const downloading = page.waitForEvent('download');
  await splitButton(page).click();

  expect(await printedIn(await downloading, testInfo.outputPath('payslips'))).toEqual({
    'Ramesh_Kumar_Oct2026.pdf': 'EMP001',
    'Lakshmi_Narayanan_Oct2026.pdf': 'EMP004',
    'Priya_Nair-Menon_Oct2026.pdf': 'EMP006',
    'S._K._Iyer_Oct2026.pdf': 'EMP007',
  });
});

test('files dropped while payslips are found or written stop that, and are found with the rest', async ({ page }) => {
  let downloads = 0;
  page.on('download', () => downloads++);
  await openTool(page);
  await choose(page, chooseFiles(page), await long());
  await drop(page, [listOf(STAFF)]);
  await allRead(page);
  await expect(page.getByText('400 employees read from this list.')).toBeVisible();

  await findButton(page).click();
  await drop(page, [LAKSHMI]);
  await expect(pdfStep(page).getByText(/, 401 pages$/)).toBeVisible();
  await expect(findButton(page)).toBeEnabled();

  await findButton(page).click();
  await expect(page.getByText(/^400 payslips found for 400 employees\./)).toBeVisible();
  await page.getByRole('region', { name: 'Check the split' }).getByRole('button', { name: 'Leave it out' }).click();
  await splitButton(page).click();
  await expect(workBar(page)).toBeVisible();
  await drop(page, [IYER]);
  await expect(pdfStep(page).getByText(/, 402 pages$/)).toBeVisible();
  await expect(splitButton(page)).toHaveCount(0);

  // The worker still answers after two pieces of work were stopped, and nothing was handed over on the way.
  await findButton(page).click();
  await expect(page.getByText(/^400 payslips found for 400 employees\./)).toBeVisible({ timeout: 60_000 * patience });
  expect(downloads).toBe(0);
});

test('a file that changes before the split is named, and gives way to the new one', async ({ page }, testInfo) => {
  const folder = testInfo.outputPath('October');
  await mkdir(folder, { recursive: true });
  const paths = [LAKSHMI, IYER].map(({ name }) => join(folder, name));
  for (const [index, { buffer }] of [LAKSHMI, IYER].entries()) await writeFile(paths[index], buffer);

  await openTool(page);
  await choose(page, chooseFiles(page), paths);
  await drop(page, [listOf(PEOPLE)]);
  await findButton(page).click();
  await expect(page.getByText(/^2 payslips found for 5 employees\./)).toBeVisible();
  // Exported once more in the meantime, over the old one and with somebody else's payslip in it.
  await writeFile(paths[1], PRIYA.buffer);
  await splitButton(page).click();

  const said = 'S. K. Iyer.pdf is no longer as it was when it was added.';
  await expect(page.getByRole('complementary').getByText(said)).toBeVisible();
  await expect(pdfStep(page).getByText(said)).toBeVisible();
  await expect(page.getByText(STALE)).toBeVisible();
  await expect(pdfStep(page).getByText('Lakshmi.pdf', { exact: true })).toBeVisible();

  await writeFile(paths[1], IYER.buffer);
  await addMore(page, paths[1]);
  await expect(page.getByText(said)).toHaveCount(0);
  await expect(filesInJob(page)).toHaveCount(2);
  await findButton(page).click();
  const downloading = page.waitForEvent('download');
  await splitButton(page).click();
  expect(await printedIn(await downloading, testInfo.outputPath('payslips'))).toEqual({
    'Lakshmi_Oct2026.pdf': 'EMP003',
    'S._K._Iyer_Oct2026.pdf': 'EMP007',
  });
});
