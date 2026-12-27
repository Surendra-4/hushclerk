import { drop } from './helpers/drop';
import { choose, chooseFiles, IYER, LAKSHMI, listOf, NARAYANAN, openTool, payrollOf, pdf, pdfStep, PEOPLE, PRIYA, staffOf } from './helpers/payslip-job';
import { listen } from './helpers/said';
import type { Said } from './helpers/said';
import { expect, test } from './helpers/test';
import { still } from './helpers/tool-page';

/** What a visitor of PayslipSplit hears who does not see the page, and where the keys go on when a pressed button is gone. */

const words = (said: readonly Said[]): string[] => said.map((each) => each.words);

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
  await page.getByRole('button', { name: 'Leave all 2 out' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeFocused();
});
