import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { openZip } from '@odt/zip';
import type { Download, Locator, Page, TestInfo } from '@playwright/test';
import { drop } from './helpers/drop';
import {
  addFolder,
  addMore,
  choose,
  chooseFiles,
  grid,
  IYER,
  LAKSHMI,
  listOf,
  lockWithLicence,
  openTool,
  pdfStep,
  PEOPLE,
  PRIYA,
  step,
} from './helpers/payslip-job';
import { expect, test } from './helpers/test';

/**
 * The sample is one whole thing: its files never stand in a job beside the visitor's own, so that nobody's real
 * payslips are matched against made-up people, or locked with their passwords. And a list that came in beside
 * payslips, and was not taken, is offered where the list is.
 */

const trySample = (page: Page): Locator => page.getByRole('button', { name: 'Try a sample payroll' });
const findButton = (page: Page): Locator => page.getByRole('button', { name: 'Find payslips' });
const splitButton = (page: Page): Locator => page.getByRole('button', { name: 'Split and download' });
const listStep = (page: Page): Locator => step(page, 'Employee list');
const listName = (page: Page): Locator => listStep(page).locator('.payslip-file .file-name');
/** Anything of the sample: its files' names, and one of its people. */
const ofSample = (page: Page): Locator => page.locator('.payslip-steps').getByText(/Sample (payroll|employee list)|Meera Bhat/);

/** The sample, as far as its payslips are found. */
async function sampleFound(page: Page): Promise<void> {
  await openTool(page);
  await trySample(page).click();
  await expect(page.getByText('6 payslips found for 6 employees.')).toBeVisible();
}

/** The files of a download, by name, written out. */
async function written(download: Download, testInfo: TestInfo): Promise<Map<string, string>> {
  const archive = await openZip(new Blob([await readFile(await download.path())]));
  const paths = new Map<string, string>();
  for (const entry of archive.entries.filter(({ name }) => name.endsWith('.pdf'))) {
    const path = testInfo.outputPath(entry.name);
    await writeFile(path, await archive.read(entry));
    paths.set(entry.name, path);
  }
  return paths;
}

for (const way of ['a folder', 'a drop'] as const) {
  test(`payslips and a list of the visitor’s own, added as ${way} over the sample, are split by that list alone`, async ({ page }, testInfo) => {
    await sampleFound(page);
    const mine = [LAKSHMI, IYER, PRIYA, listOf(PEOPLE)];
    if (way === 'a drop') await drop(page, mine);
    else {
      const folder = testInfo.outputPath('October');
      await mkdir(folder, { recursive: true });
      for (const { name, buffer } of mine) await writeFile(join(folder, name), buffer);
      await addFolder(page, folder);
    }
    await expect(pdfStep(page).getByText('3 PDFs', { exact: true })).toBeVisible();
    await expect(listName(page)).toHaveText('employees.csv');
    await expect(page.getByText('5 employees read from this list.')).toBeVisible();
    await expect(ofSample(page)).toHaveCount(0);
    await expect(page.getByText(/was not used/)).toHaveCount(0);

    await findButton(page).click();
    await expect(page.getByText('3 payslips found for 5 employees. 2 employees have no page.', { exact: true })).toBeVisible();
    await expect(grid(page).getByText(/Meera Bhat/)).toHaveCount(0);
    const downloading = page.waitForEvent('download');
    await splitButton(page).click();
    const files = await written(await downloading, testInfo);
    expect([...files.keys()]).toEqual(['Lakshmi_Oct2026.pdf', 'Priya_Nair-Menon_Oct2026.pdf', 'S._K._Iyer_Oct2026.pdf']);
  });
}

test('the sample asked for over a list of the visitor’s own takes its place, and finds its payslips', async ({ page }) => {
  await openTool(page);
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('employees.csv is the employee list, which comes second.')).toBeVisible();

  await trySample(page).click();
  await expect(page.getByText('6 payslips found for 6 employees.')).toBeVisible();
  await expect(listName(page)).toHaveText('Sample employee list.xlsx');
  await expect(page.getByText(/was not used/)).toHaveCount(0);
});

test('payslips of the visitor’s own added over the sample leave it wholly, and their list is asked for', async ({ page }) => {
  await sampleFound(page);
  await addMore(page, [LAKSHMI, IYER]);

  await expect(pdfStep(page).getByText('2 PDFs', { exact: true })).toBeVisible();
  await expect(listStep(page).getByRole('button', { name: 'Choose a file' })).toBeVisible();
  await expect(ofSample(page)).toHaveCount(0);
  await expect(findButton(page)).toBeDisabled();
  await expect(page.getByText('Add the employee list first.')).toBeVisible();
});

test('a list of the visitor’s own opened over the sample leaves its payslips behind, and waits for theirs', async ({ page }) => {
  await sampleFound(page);
  await choose(page, listStep(page).getByRole('button', { name: 'Open another list' }), listOf(PEOPLE));

  // Back at the panel that asks for the payslips, with the list kept.
  await expect(page.getByText('employees.csv is the employee list, which comes second.')).toBeVisible();
  await expect(page.locator('.workspace')).toHaveCount(0);
  await expect(page.locator('[data-tool-hero]')).toHaveAttribute('data-state', 'empty');
  await choose(page, chooseFiles(page), LAKSHMI);
  await expect(listName(page)).toHaveText('employees.csv');
  await expect(ofSample(page)).toHaveCount(0);
});

test('a list put right and added again beside its payslips is offered where the old one stands, and locks with its passwords', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openTool(page);
  await choose(page, chooseFiles(page), [LAKSHMI, IYER]);
  await drop(page, [listOf(PEOPLE)]);
  await lockWithLicence(page);
  await findButton(page).click();
  await expect(splitButton(page)).toBeEnabled();
  // The table and the page on show in view, and the list above them out of sight.
  await grid(page).getByRole('row', { name: 'S. K. Iyer' }).click();
  await page.locator('.payslip-page-view').scrollIntoViewIfNeeded();
  await expect(listName(page)).not.toBeInViewport();

  const corrected = listOf(PEOPLE.map(([id, name]) => [id, name, `new-${id}-pass`]));
  await drop(page, [LAKSHMI, corrected]);
  const note = listStep(page).locator('.payslip-unused');
  await expect(note).toContainText('The new employees.csv was not used: the one added before is still the employee list.');
  await expect(note).toBeInViewport({ ratio: 1 });
  await note.getByRole('button', { name: 'Use the new employees.csv' }).click();
  await expect(note).toHaveCount(0);

  const downloading = page.waitForEvent('download');
  await splitButton(page).click();
  const path = (await written(await downloading, testInfo)).get('Lakshmi_Oct2026.pdf') ?? '';
  const opens = (password: string): boolean => spawnSync('qpdf', [`--password=${password}`, '--check', path]).status === 0;
  expect(execFileSync('qpdf', ['--show-encryption', `--password=new-EMP003-pass`, path], { encoding: 'utf8' })).toContain('R = 6');
  expect(opens('new-EMP003-pass')).toBe(true);
  expect(opens('LL-pan-3')).toBe(false);
});
