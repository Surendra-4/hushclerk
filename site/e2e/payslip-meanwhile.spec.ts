import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openZip } from '@odt/zip';
import type { Download, Locator, Page } from '@playwright/test';
import { drop } from './helpers/drop';
import { holdEffects } from './helpers/hold-effects';
import { patience } from './helpers/patience';
import {
  addMore,
  allRead,
  choose,
  chooseFiles,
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
      // Pressed while the PDF is read, and let go of once it has been: what was read waits for that.
      await pressed[2].hover();
      await page.mouse.down();
      await expect(pdfStep(page).getByText('400 of 400 pages')).toBeVisible({ timeout: 120_000 * patience });
      await page.mouse.up();
      await allRead(page);
      await expect(filesInJob(page)).toHaveCount(3);
      await expect(page.getByText('letter.pdf is not a PDF.')).toHaveCount(0);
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

test('a list that cannot be read says so on the opening panel, and a better one takes its place', async ({ page }) => {
  await openTool(page);
  await drop(page, [{ name: 'staff.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004 cut short') }]);
  await expect(page.getByText('staff.xlsx is damaged and cannot be read.')).toBeVisible();
  await expect(page.getByText(/which comes second/)).toHaveCount(0);
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('employees.csv is the employee list, which comes second.')).toBeVisible();
  await expect(page.getByText(/^staff\.xlsx/)).toHaveCount(0);
});

for (const [what, files] of [['a PDF', [LAKSHMI]], ['a list', [listOf(PEOPLE)]]] as const) {
  test(`${what} that arrives as the panel is drawn is read`, async ({ page }) => {
    const letEffectsRun = await holdEffects(page);
    await openTool(page);
    await drop(page, files);
    // Until the drop has been taken by the panel, which the page has no other sign for.
    await page.waitForTimeout(500);
    await letEffectsRun();

    if (what === 'a list') await drop(page, [LAKSHMI]);
    await allRead(page);
    await expect(pdfStep(page).getByText(/, 1 page$/)).toBeVisible();
    if (what === 'a list') await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  });
}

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

test('files that change before the split are all named, and give way to the new ones', async ({ page }, testInfo) => {
  const folder = testInfo.outputPath('October');
  await mkdir(folder, { recursive: true });
  const files = [LAKSHMI, IYER, RAMESH];
  const paths = files.map(({ name }) => join(folder, name));
  for (const [index, { buffer }] of files.entries()) await writeFile(paths[index], buffer);

  await openTool(page);
  await choose(page, chooseFiles(page), paths);
  await drop(page, [listOf(PEOPLE)]);
  await findButton(page).click();
  await expect(page.getByText(/^3 payslips found for 5 employees\./)).toBeVisible();
  // Exported once more in the meantime, over the old ones, and one with somebody else's payslip in it.
  await writeFile(paths[0], NARAYANAN.buffer);
  await writeFile(paths[1], PRIYA.buffer);
  await splitButton(page).click();

  const said = 'Lakshmi.pdf and S. K. Iyer.pdf have changed since they were added.';
  await expect(page.getByRole('complementary').getByText(said)).toBeVisible();
  await expect(pdfStep(page).getByText(said)).toBeVisible();
  await expect(page.getByText(STALE)).toBeVisible();
  await expect(pdfStep(page).getByText('Ramesh Kumar.pdf', { exact: true })).toBeVisible();
  // The step that is to be put right has no tick while the files that changed wait there.
  await expect(pdfStep(page)).toHaveAttribute('data-state', 'open');

  await writeFile(paths[0], LAKSHMI.buffer);
  await writeFile(paths[1], IYER.buffer);
  await addMore(page, paths.slice(0, 2));
  await expect(page.getByText(said)).toHaveCount(0);
  await expect(filesInJob(page)).toHaveCount(3);
  await expect(pdfStep(page)).toHaveAttribute('data-state', 'done');
  await findButton(page).click();
  const downloading = page.waitForEvent('download');
  await splitButton(page).click();
  expect(await printedIn(await downloading, testInfo.outputPath('payslips'))).toEqual({
    'Lakshmi_Oct2026.pdf': 'EMP003',
    'Ramesh_Kumar_Oct2026.pdf': 'EMP001',
    'S._K._Iyer_Oct2026.pdf': 'EMP007',
  });
});

test('a file that a split stopped at for no known reason gives way to a new one of its name', async ({ page }) => {
  // The first split is answered as if the engine had stopped at the second file.
  await page.addInitScript(() => {
    let answered = false;
    const listen = Worker.prototype.addEventListener;
    Worker.prototype.addEventListener = function (this: Worker, type: string, listener: EventListenerOrEventListenerObject) {
      listen.call(this, type, (event) => {
        const data: unknown = event instanceof MessageEvent ? event.data : undefined;
        if (!answered && data instanceof Object && 'value' in data && data.value instanceof Object && 'built' in data.value) {
          answered = true;
          data.value = { stoppedBy: { files: [1], code: 'not-split' } };
        }
        if (typeof listener === 'function') listener(event);
      });
    };
  });
  await openTool(page);
  await choose(page, chooseFiles(page), [LAKSHMI, IYER]);
  await drop(page, [listOf(PEOPLE)]);
  await findButton(page).click();
  await splitButton(page).click();
  await expect(page.getByRole('complementary').getByText('S. K. Iyer.pdf could not be split.')).toBeVisible();
  // What was found stays, and the split can be tried again.
  await expect(splitButton(page)).toBeEnabled();
  await expect(filesInJob(page)).toHaveCount(2);

  await addMore(page, IYER);
  await allRead(page);
  await expect(filesInJob(page)).toHaveCount(2);
  await expect(pdfStep(page).getByText(/is a copy of|more than once/)).toHaveCount(0);
  await findButton(page).click();
  const downloading = page.waitForEvent('download');
  await splitButton(page).click();
  expect((await downloading).suggestedFilename()).toBe('payslips_Oct2026.zip');
});

test('a file that changes and has a copy in the job goes by one name', async ({ page }, testInfo) => {
  const path = testInfo.outputPath(LAKSHMI.name);
  await writeFile(path, LAKSHMI.buffer);
  await openTool(page);
  await choose(page, chooseFiles(page), path);
  await allRead(page);
  // The same payslip once more under the same name, from another place, and another one.
  await addMore(page, [LAKSHMI, IYER]);
  await drop(page, [listOf(PEOPLE)]);
  await expect(pdfStep(page).getByText('Lakshmi.pdf was added more than once.')).toBeVisible();
  await findButton(page).click();
  await expect(page.getByText(/^2 payslips found for 5 employees\./)).toBeVisible();
  await writeFile(path, PRIYA.buffer);
  await splitButton(page).click();

  const said = /^(.+) has changed since it was added\.$/;
  await expect(pdfStep(page).getByText(said)).toBeVisible();
  const [beside] = await page.getByRole('complementary').getByText(said).allTextContents();
  await expect(pdfStep(page).getByText(said)).toHaveText(beside);
  // The copy has the name in the job now, and the one that changed another.
  await expect(filesInJob(page)).toHaveText([/^Lakshmi\.pdf/, /^S\. K\. Iyer\.pdf/]);
  expect(beside).toMatch(/^Lakshmi \(2\)\.pdf /);
});
