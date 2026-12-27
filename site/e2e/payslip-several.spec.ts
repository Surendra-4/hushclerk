import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, utimes, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSpreadsheet } from '@odt/sheets';
import { openZip } from '@odt/zip';
import type { Locator, Page } from '@playwright/test';
import { drop } from './helpers/drop';
import {
  addFolder,
  addMore,
  allRead,
  choose,
  chooseFiles,
  filesInJob,
  FOUR,
  grid,
  IYER,
  LAKSHMI,
  letterTo,
  listOf,
  lockWithLicence,
  NARAYANAN,
  openTool,
  payrollOf,
  payslipOf,
  pdf,
  pdfOf,
  pdfStep,
  PEOPLE,
  PRIYA,
  RAMESH,
  shownRows,
  staffOf,
  step,
} from './helpers/payslip-job';
import { expect, test } from './helpers/test';
import { still } from './helpers/tool-page';

/** PayslipSplit with several PDFs in one job. */

const fixture = (name: string): string => fileURLToPath(new URL(`./fixtures/payslip/${name}`, import.meta.url));
/** One PDF with the payslips of another company for November: 14 pages. */
const NOVEMBER = fixture('payroll.pdf');

const run = (tool: string, args: readonly string[]): string => execFileSync(tool, args, { encoding: 'utf8' });
const opensWith = (path: string, password: string): boolean => spawnSync('qpdf', [`--password=${password}`, '--check', path]).status === 0;

test('payslips that came one to a file are named and locked in one job', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTool(page);

  // Some by the file dialog, the others and the list dropped on the workspace.
  await choose(page, chooseFiles(page), [RAMESH, NARAYANAN, LAKSHMI]);
  const pdfs = pdfStep(page);
  await expect(pdfs.getByText('3 PDFs', { exact: true })).toBeVisible();
  await expect(pdfs.getByText(/, 3 pages$/)).toBeVisible();
  await expect(filesInJob(page)).toHaveText([/^Lakshmi\.pdf1 page/, /^Lakshmi Narayanan\.pdf1 page/, /^Ramesh Kumar\.pdf1 page/]);
  await drop(page, [IYER, listOf(PEOPLE), PRIYA]);
  await expect(pdfs.getByText('5 PDFs', { exact: true })).toBeVisible();
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();

  // One is taken out, which after a key leaves the focus with the next, and is then added again.
  await page.getByRole('button', { name: 'Take Priya Nair-Menon.pdf out' }).press('Enter');
  await expect(pdfs.getByText('4 PDFs', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take Ramesh Kumar.pdf out' })).toBeFocused();
  await addMore(page, PRIYA);
  await expect(pdfs.getByText('5 PDFs', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('5 payslips found for 5 employees.', { exact: true })).toBeVisible();
  await expect(grid(page).getByRole('columnheader')).toHaveText(['Employee', 'ID', 'From', 'Matched by', 'File name', 'To check']);
  const order = [1, 2, 3, 0, 4].map((row) => PEOPLE[row]);
  expect(await shownRows(page)).toEqual(
    order.map(([id, name]) => [name, id, name, 'ID and name', `${name.replaceAll(' ', '_')}_Oct2026.pdf`, '']),
  );

  // The page on show says which file it is from.
  await grid(page).getByRole('row', { name: 'Lakshmi Narayanan' }).click();
  await expect(page.getByRole('heading', { name: 'Lakshmi Narayanan.pdf' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Page 1 of Lakshmi Narayanan.pdf' })).toBeVisible();
  await grid(page).getByRole('row', { name: 'S. K. Iyer' }).click();
  await expect(page.getByRole('img', { name: 'Page 1 of S. K. Iyer.pdf' })).toBeVisible();

  await lockWithLicence(page);
  await expect(page.getByText('5 payslips will be written, each locked with its employee’s password.')).toBeVisible();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Split and download' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe('payslips_Oct2026.zip');
  await expect(page.getByText('It holds 5 payslips, all locked, and a summary sheet that lists them.', { exact: true })).toBeVisible();

  const archive = await openZip(new Blob([await readFile(await download.path())]));
  const names = PEOPLE.map(([, name]) => `${name.replaceAll(' ', '_')}_Oct2026.pdf`);
  expect(archive.entries.map(({ name }) => name)).toEqual(['_summary.xlsx', ...names]);
  const dir = testInfo.outputPath('payslips');
  await mkdir(dir, { recursive: true });
  for (const [index, [id, , password]] of PEOPLE.entries()) {
    const path = join(dir, names[index]);
    await writeFile(path, await archive.read(names[index]));
    expect(spawnSync('qpdf', ['--requires-password', path]).status).toBe(0);
    expect(opensWith(path, PEOPLE[(index + 1) % PEOPLE.length][2])).toBe(false);
    expect(opensWith(path, password)).toBe(true);
    expect(run('pdfinfo', ['-upw', password, path])).toMatch(/^Pages:\s+1$/m);
    const words = new Set(run('pdftotext', ['-upw', password, '-layout', path, '-']).split(/\s+/));
    expect(PEOPLE.filter(([other]) => words.has(other)).map(([other]) => other)).toEqual([id]);
  }
  const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
  expect(summary.rows).toEqual([
    ['Employee', 'ID', 'File', 'Taken from', 'Protected', 'Note'],
    ...PEOPLE.map(([id, name], index) => [name, id, names[index], `${name}.pdf`, 'Yes']),
  ]);
  expect(errors).toEqual([]);
});

test('payslips added to a job beside other files leave its employee list as it was', async ({ page }, testInfo) => {
  const folder = testInfo.outputPath('October');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, LAKSHMI.name), LAKSHMI.buffer);
  await writeFile(join(folder, PRIYA.name), PRIYA.buffer);
  await writeFile(join(folder, 'export log.txt'), 'Exported 2 payslips on 31 October 2026\r\nNo errors\r\n');
  await openTool(page);
  await choose(page, chooseFiles(page), [IYER, RAMESH]);
  await drop(page, [listOf(PEOPLE)]);
  // A column the visitor chose, which a list read anew would not have.
  const id = page.getByLabel('Employee ID', { exact: true });
  await id.selectOption({ label: 'Not in the list' });
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('2 payslips found for 5 employees. 3 employees have no page.', { exact: true })).toBeVisible();

  const listStep = step(page, 'Employee list');
  const named = listStep.locator('.payslip-file .file-name');
  // Said where the list is, with the button that takes the other after all.
  const note = listStep.locator('.payslip-unused');
  await addFolder(page, folder);
  await expect(pdfStep(page).getByText('4 PDFs', { exact: true })).toBeVisible();
  await expect(note).toContainText('export log.txt was not used: employees.csv is still the employee list.');
  await expect(note.getByRole('button', { name: 'Use export log.txt instead' })).toBeVisible();
  await expect(named).toHaveText('employees.csv');
  await expect(id.locator('option:checked')).toHaveText('Not in the list');
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('4 payslips found for 5 employees. 1 employee has no page.', { exact: true })).toBeVisible();

  // Last month's list has the same headings, and only its name would show that it had taken this one's place.
  await drop(page, [NARAYANAN, listOf([['EMP901', 'Zubin Mistry']], undefined, 'employees September.csv')]);
  await expect(note).toContainText('employees September.csv was not used: employees.csv is still the employee list.');
  await expect(named).toHaveText('employees.csv');
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  // It stays while more is added, and the button takes that list as "Open another list" would.
  await addMore(page, pdf('four.pdf', FOUR));
  await expect(note).toContainText('employees September.csv was not used');
  await note.getByRole('button', { name: 'Use employees September.csv instead' }).press('Enter');
  await expect(named).toHaveText('employees September.csv');
  await expect(page.getByText('1 employee read from this list.')).toBeVisible();
  await expect(note).toHaveCount(0);
  await expect(listStep.getByRole('button', { name: 'Open another list' })).toBeFocused();

  // Of two list files beside payslips neither is offered, and the note goes when it is dismissed.
  await drop(page, [LAKSHMI, listOf(PEOPLE, undefined, 'a.csv'), listOf(PEOPLE, undefined, 'b.csv')]);
  await expect(note).toContainText('a.csv and b.csv were not used: employees September.csv is still the employee list.');
  await expect(note).toContainText('To use one of them, open it with “Open another list”.');
  await expect(note.getByRole('button')).toHaveText(['Dismiss']);
  await note.getByRole('button', { name: 'Dismiss' }).click();
  await expect(note).toHaveCount(0);

});

test('a list that comes by itself is offered beside the one there is, unless the list’s own button opened it', async ({ page }, testInfo) => {
  const folder = testInfo.outputPath('Notes');
  await mkdir(folder, { recursive: true });
  await writeFile(join(folder, 'readme.txt'), 'Run the October payroll first.\r\n');
  await openTool(page);
  await choose(page, chooseFiles(page), [IYER, RAMESH]);
  await drop(page, [listOf(PEOPLE)]);
  // A column the visitor chose, which a list read anew would not have.
  const id = page.getByLabel('Employee ID', { exact: true });
  await id.selectOption({ label: 'Not in the list' });
  const listStep = step(page, 'Employee list');
  const named = listStep.locator('.payslip-file .file-name');
  const note = listStep.locator('.payslip-unused');

  // A folder with no PDF in it, which holds a text file.
  await addFolder(page, folder);
  await expect(note).toContainText('readme.txt was not used: employees.csv is still the employee list.');
  await expect(note.getByRole('button', { name: 'Use readme.txt instead' })).toBeVisible();
  await expect(named).toHaveText('employees.csv');
  await expect(id.locator('option:checked')).toHaveText('Not in the list');

  // The list put right and dropped on the page: one press puts it in the place of the old one.
  await drop(page, [listOf(PEOPLE.slice(0, 2))]);
  await expect(note).toContainText('The new employees.csv was not used: the one added before is still the employee list.');
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  await note.getByRole('button', { name: 'Use the new employees.csv' }).click();
  await expect(page.getByText('2 employees read from this list.')).toBeVisible();
  await expect(id.locator('option:checked')).toHaveText('Not in the list');
  await expect(note).toHaveCount(0);

  // The list's own button puts another in its place at once.
  await choose(page, listStep.getByRole('button', { name: 'Open another list' }), listOf(PEOPLE.slice(0, 3), undefined, 'three.csv'));
  await expect(named).toHaveText('three.csv');
  await expect(page.getByText('3 employees read from this list.')).toBeVisible();
  await expect(note).toHaveCount(0);
});

test('a second list on the opening panel is offered under the one that is kept, and the note goes with it into the steps', async ({ page }) => {
  await openTool(page);
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('employees.csv is the employee list, which comes second.')).toBeVisible();
  const note = page.locator('.payslip-unused');
  await drop(page, [listOf(PEOPLE.slice(0, 2), undefined, 'two.csv')]);
  await expect(note).toContainText('two.csv was not used: employees.csv is still the employee list.');
  await note.getByRole('button', { name: 'Use two.csv instead' }).press('Enter');
  await expect(page.getByText('two.csv is the employee list, which comes second.')).toBeVisible();
  await expect(note).toHaveCount(0);
  await expect(chooseFiles(page)).toBeFocused();

  await drop(page, [listOf(PEOPLE, undefined, 'five.csv')]);
  await expect(note).toContainText('five.csv was not used: two.csv is still the employee list.');
  await choose(page, chooseFiles(page), LAKSHMI);
  const listStep = step(page, 'Employee list');
  await expect(listStep.locator('.payslip-unused')).toContainText('five.csv was not used: two.csv is still the employee list.');
  await expect(listStep.locator('.payslip-file .file-name')).toHaveText('two.csv');
});

test('of two lists that were not used, the note names no button that is not there', async ({ page }) => {
  await openTool(page);
  await drop(page, [listOf(PEOPLE)]);
  const two = [listOf(PEOPLE, undefined, 'a.csv'), listOf(PEOPLE, undefined, 'b.csv')];
  // On the opening panel no button opens a list, and one that is added by itself is offered with its own.
  await drop(page, two);
  const note = page.locator('.payslip-unused');
  await expect(note).toContainText('a.csv and b.csv were not used: employees.csv is still the employee list.');
  await expect(note).toContainText('To use one of them, add it by itself.');
  await expect(note).not.toContainText('Open another list');
  await expect(note.getByRole('button')).toHaveText(['Dismiss']);
  await drop(page, [listOf(PEOPLE, undefined, 'b.csv')]);
  await expect(note.getByRole('button', { name: 'Use b.csv instead' })).toBeVisible();

  // The second step has that button once it is open, and the note names it only then.
  await drop(page, two);
  await choose(page, chooseFiles(page), pdf('October.pdf', Buffer.from('Dear Sir')));
  const listStep = step(page, 'Employee list');
  const carried = listStep.locator('.payslip-unused');
  await expect(carried).toContainText('To use one of them, add it by itself.');
  await expect(listStep.getByRole('button', { name: 'Open another list' })).toHaveCount(0);
  await addMore(page, LAKSHMI);
  await expect(carried).toContainText('To use one of them, open it with “Open another list”.');
  await expect(listStep.getByRole('button', { name: 'Open another list' })).toBeVisible();
});

test('an offered list that holds nothing leaves the list there is in its place, on the opening panel and in the second step', async ({ page }) => {
  const empty = { name: 'empty.csv', mimeType: 'text/csv', buffer: Buffer.alloc(0) };
  const refused = 'empty.csv could not be read: employees.csv is still the employee list.';
  const note = page.locator('.payslip-unused');
  await openTool(page);
  await drop(page, [listOf(PEOPLE)]);
  await drop(page, [empty]);
  await note.getByRole('button', { name: 'Use empty.csv instead' }).press('Enter');
  await expect(note).toContainText(refused);
  await expect(note).toContainText('There is nothing in it to read.');
  await expect(note.getByRole('button')).toHaveText(['Dismiss']);
  await expect(page.getByText('employees.csv is the employee list, which comes second.')).toBeVisible();
  await expect(chooseFiles(page)).toBeFocused();

  await choose(page, chooseFiles(page), [IYER, RAMESH]);
  const listStep = step(page, 'Employee list');
  const named = listStep.locator('.payslip-file .file-name');
  await expect(named).toHaveText('employees.csv');
  await drop(page, [empty]);
  await listStep.getByRole('button', { name: 'Use empty.csv instead' }).press('Enter');
  await expect(note).toContainText(refused);
  await expect(named).toHaveText('employees.csv');
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  await expect(listStep.getByRole('button', { name: 'Open another list' })).toBeFocused();
  await note.getByRole('button', { name: 'Dismiss' }).click();
  await expect(note).toHaveCount(0);
});

test('an offered list that was saved again is not put in the place of the one there is unless it can be read', async ({ page, browserName }, testInfo) => {
  const path = testInfo.outputPath('two.csv');
  await writeFile(path, listOf(PEOPLE.slice(0, 2)).buffer);
  // Saved a minute before it is added, so that the next save has another time on it.
  const before = new Date(Date.now() - 60_000);
  await utimes(path, before, before);
  await openTool(page);
  await choose(page, chooseFiles(page), [IYER, RAMESH]);
  await drop(page, [listOf(PEOPLE)]);
  // A column the visitor chose, which a list read anew would not have.
  const id = page.getByLabel('Employee ID', { exact: true });
  await id.selectOption({ label: 'Not in the list' });
  await page.getByRole('button', { name: 'Find payslips' }).click();
  const found = page.getByText('2 payslips found for 5 employees. 3 employees have no page.', { exact: true });
  await expect(found).toBeVisible();
  const rows = await shownRows(page);

  const listStep = step(page, 'Employee list');
  const named = listStep.locator('.payslip-file .file-name');
  const note = listStep.locator('.payslip-unused');
  await addMore(page, path);
  await expect(note).toContainText('two.csv was not used: employees.csv is still the employee list.');
  await writeFile(path, listOf(PEOPLE.slice(0, 3)).buffer);
  await note.getByRole('button', { name: 'Use two.csv instead' }).press('Enter');

  // Firefox reads what was saved last, and so takes it.
  if (browserName === 'firefox') {
    await expect(named).toHaveText('two.csv');
    await expect(page.getByText('3 employees read from this list.')).toBeVisible();
    await expect(note).toHaveCount(0);
    return;
  }
  await expect(note).toContainText('two.csv could not be read: employees.csv is still the employee list.');
  await expect(note).toContainText('Check that it has finished downloading or copying and has not been moved, then choose it again.');
  await expect(note.getByRole('button')).toHaveText(['Dismiss']);
  await expect(named).toHaveText('employees.csv');
  await expect(id.locator('option:checked')).toHaveText('Not in the list');
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  await expect(found).toBeVisible();
  expect(await shownRows(page)).toEqual(rows);
});

test('a folder is taken whole: the payslips in it and the list beside them', async ({ page }, testInfo) => {
  const folder = testInfo.outputPath('Payroll');
  for (const [month, files] of [['October', [RAMESH, LAKSHMI]], ['October corrected', [pdf('Lakshmi.pdf', FOUR)]]] as const) {
    await mkdir(join(folder, month), { recursive: true });
    for (const { name, buffer } of files) await writeFile(join(folder, month, name), buffer);
  }
  await writeFile(join(folder, 'employees.csv'), listOf(PEOPLE).buffer);

  await openTool(page);
  await choose(page, page.getByRole('button', { name: 'Choose a folder' }), folder);
  await expect(pdfStep(page).getByText('3 PDFs', { exact: true })).toBeVisible();
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();
  // Two files of one name are told apart by the folders they came in.
  await expect(filesInJob(page)).toHaveText([
    /^Payroll\/October corrected\/Lakshmi\.pdf4 pages/,
    /^Payroll\/October\/Lakshmi\.pdf1 page/,
    /^Ramesh Kumar\.pdf1 page/,
  ]);
});

test('files that cannot be used, and a copy, are named and do not stop the rest', async ({ page }, testInfo) => {
  await openTool(page);
  const locked = testInfo.outputPath('locked.pdf');
  run('qpdf', ['--encrypt', 'open-me', 'owner', '256', '--', NOVEMBER, locked]);

  await choose(page, chooseFiles(page), [
    LAKSHMI,
    pdf('Lakshmi (1).pdf', LAKSHMI.buffer),
    pdf('Damaged one.pdf', RAMESH.buffer.subarray(0, 9000)),
    pdf('Damaged two.pdf', PRIYA.buffer.subarray(0, 9000)),
    pdf('locked.pdf', readFileSync(locked)),
    pdf('letter.pdf', Buffer.from('Dear Sir or Madam')),
    pdf('scan.pdf', readFileSync(fixture('scanned.pdf'))),
    pdf('payroll.pdf', FOUR),
  ]);
  const pdfs = pdfStep(page);
  await expect(pdfs.getByText('2 PDFs', { exact: true })).toBeVisible();
  await expect(pdfs.getByText(/, 5 pages,$/)).toBeVisible();
  await expect(pdfs.getByText('6 added files not used', { exact: true })).toBeVisible();
  for (const said of [
    'Damaged one.pdf and Damaged two.pdf are damaged and cannot be read.',
    'locked.pdf is protected with a password.',
    'letter.pdf is not a PDF.',
    'scan.pdf is a scan.',
    'Lakshmi (1).pdf is a copy of Lakshmi.pdf.',
  ]) {
    await expect(pdfs.getByText(said, { exact: true })).toBeVisible();
  }
  await expect(pdfs.getByText(/ The job goes on with the 2 PDFs that can be used\.$/)).toHaveCount(4);
  await pdfs.getByRole('button', { name: 'Leave them out' }).click();
  await expect(pdfs.getByText(/^Damaged one/)).toHaveCount(0);
  await expect(pdfs.getByText('4 added files not used', { exact: true })).toBeVisible();

  // Of more than three with the same fault the title names the first, and all are listed under it, by folder where two are called the same.
  const cut = (name: string) => pdf(name, IYER.buffer.subarray(0, 9000));
  await addMore(page, ['one', 'two', 'three', 'four', 'four'].map((name) => cut(`Cut ${name}.pdf`)));
  await expect(pdfs.getByText('Cut four.pdf, Cut four (2).pdf, Cut one.pdf and 2 more are damaged and cannot be read.', { exact: true })).toBeVisible();
  await pdfs.getByText('All 5 files', { exact: true }).click();
  await expect(pdfs.getByRole('list', { name: 'All 5 files' }).getByRole('listitem')).toHaveText([
    'Cut four.pdf', 'Cut four (2).pdf', 'Cut one.pdf', 'Cut three.pdf', 'Cut two.pdf',
  ]);

  // Two lists and something else among the files that are dropped: one list is taken, and it is said which.
  const people = [...PEOPLE.slice(0, 2), ['EMP008', "Maria D'Souza", 'x'], ['EMP002', 'Ramesh Kumar Singh', 'x'], ['EMP009', 'Venkata Satyanarayana Subrahmanyam Chandrasekhara Rao', 'x']];
  await drop(page, [
    { name: 'a-notes.txt', mimeType: 'text/plain', buffer: Buffer.from('Call the bank') },
    listOf(people),
    { name: 'masters.xml', mimeType: 'text/xml', buffer: Buffer.from('<x/>') },
  ]);
  await expect(page.getByText('employees.csv was taken, and the other lists were left out.')).toBeVisible();
  await expect(page.getByText('masters.xml was left out.')).toBeVisible();
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();

  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('5 payslips found for 5 employees.', { exact: true })).toBeVisible();
  expect((await shownRows(page)).map((cells) => [cells[1], cells[2]])).toEqual([
    ['EMP003', 'Lakshmi'],
    ['EMP008', 'payroll, page 1'],
    ['EMP001', 'payroll, page 2'],
    ['EMP002', 'payroll, page 3'],
    ['EMP009', 'payroll, page 4'],
  ]);
  await grid(page).getByRole('row', { name: 'Ramesh Kumar Singh' }).click();
  await expect(page.getByRole('heading', { name: 'Page 3 of 4 in payroll.pdf' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Page 3 of payroll.pdf' })).toBeVisible();
});

test('a payslip whose file is named after somebody missing from the list waits for a decision', async ({ page }) => {
  await openTool(page);
  await choose(page, chooseFiles(page), [LAKSHMI, NARAYANAN, IYER]);
  // The list has names and no IDs, and Lakshmi Narayanan is not on it.
  await drop(page, [listOf([['Lakshmi'], ['S. K. Iyer']], ['Name'])]);
  await expect(page.getByText('2 employees read from this list.')).toBeVisible();
  await page.getByRole('button', { name: 'Find payslips' }).click();

  // Without IDs Lakshmi's own payslip waits as well: which of the two is hers, only a person can say.
  await expect(page.getByText('1 payslip found for 2 employees. 2 pages need a look. 1 employee has no page.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lakshmi.pdf' })).toBeVisible();
  await page.getByLabel('This page belongs to').selectOption({ label: 'Lakshmi' });
  await expect(page.getByRole('heading', { name: 'Lakshmi Narayanan.pdf' })).toBeVisible();
  await expect(grid(page).getByText(/This page matches Lakshmi, but its file is named after someone who is not on the list\./)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeDisabled();
  await page.getByLabel('This page belongs to').selectOption({ label: 'No one: leave this page out' });
  await expect(page.getByText('2 payslips will be written, one PDF for each employee.')).toBeVisible();
});

/** Six employees, four payslips and a letter: one page waits, the letter is marked, and two have no page. */
async function payslipsAndALetter(page: Page): Promise<void> {
  // V. Das is not on the list. His payslip names his manager, who is.
  const payroll = await pdfOf([
    payslipOf(SIX[0]),
    payslipOf(['EMP002', 'P. Nair']),
    payslipOf(['EMP097', 'V. Das'], 'October 2026', ['Reporting to: Anil Sharma']),
    payslipOf(SIX[3]),
  ]);
  await openTool(page);
  await choose(page, chooseFiles(page), [pdf('payroll.pdf', payroll), pdf('letter.pdf', await letterTo('Kavita Rao'))]);
  await drop(page, [listOf(SIX, ['ID', 'Name'])]);
  await page.getByRole('button', { name: 'Find payslips' }).click();
}

const SIX = [['EMP001', 'Ramesh Kumar'], ['EMP002', 'Priya Nair'], ['EMP003', 'Anil Sharma'], ['EMP004', 'Meera Das'], ['EMP005', 'Kavita Rao'], ['EMP006', 'Sunil Iyer']];

test('a marked letter and an employee without a page stay in view as the last waiting page is decided', async ({ page }) => {
  await payslipsAndALetter(page);
  const needsLook = page.getByRole('button', { name: 'Needs a look' });
  // The page that waits, the letter’s row, and the two employees without a page.
  await expect(needsLook).toHaveText(/4$/);
  await needsLook.click();
  await page.getByLabel('This page belongs to').selectOption({ label: 'Anil Sharma (EMP003)' });

  await expect(needsLook).toHaveText(/2$/);
  await expect(needsLook).toHaveAttribute('aria-pressed', 'true');
  expect(await whose(page)).toEqual(['Kavita Rao', 'Sunil Iyer']);
});

test('a letter among the payslips decides nothing for them, and is marked where it is filed as a payslip', async ({ page }, testInfo) => {
  await payslipsAndALetter(page);

  await expect(page.getByText('4 payslips found for 6 employees. 2 pages need a look. 2 employees have no page.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Page 3 of 4 in payroll.pdf' })).toBeVisible();
  const why =
    'Would go to Anil Sharma (EMP003) only because letter.pdf is in this job, and letter.pdf does not read like the payslips here. Choose who the page belongs to, or no one.';
  await expect(page.locator('.payslip-page-title').getByText(why, { exact: true })).toBeVisible();
  const rowOf = (name: string) => grid(page).getByRole('row', { name }).first().getByRole('gridcell');
  await expect(rowOf('No one yet').nth(2)).toHaveText('payroll, page 3');
  await expect(rowOf('No one yet').last()).toHaveText(why);
  // The letter itself goes to whom it is to, since it names her and no one else, and it is marked for a look.
  const unlike = 'letter.pdf does not read like the payslips here. Check that this is Kavita Rao’s payslip.';
  await expect(rowOf('Kavita Rao')).toHaveText(['Kavita Rao', 'EMP005', 'letter', 'Name', 'Kavita_Rao_Oct2026.pdf', unlike]);
  const needsLook = page.getByRole('button', { name: 'Needs a look' });
  // The page that waits, the letter's row, and the two employees without a page.
  await expect(needsLook).toHaveText(/4$/);
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeDisabled();

  await page.getByLabel('This page belongs to').selectOption({ label: 'Anil Sharma (EMP003)' });
  await expect(rowOf('Anil Sharma').nth(3)).toHaveText('By you');
  // The mark holds nothing back: the letter would be written as her payslip.
  await expect(page.getByText('5 payslips will be written, one PDF for each employee.')).toBeVisible();

  await grid(page).getByRole('row', { name: 'Kavita Rao' }).click();
  await expect(page.locator('.payslip-page-title').getByText(unlike, { exact: true })).toBeVisible();
  await page.getByLabel('This page belongs to').selectOption({ label: 'No one: leave this page out' });
  await expect(grid(page).getByText(unlike)).toHaveCount(0);
  await expect(page.getByText('4 payslips will be written, one PDF for each employee.')).toBeVisible();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Split and download' }).click();
  const archive = await openZip(new Blob([await readFile(await (await downloading).path())]));
  const entries = archive.entries.filter(({ name }) => name.endsWith('.pdf'));
  expect(entries.map(({ name }) => name).filter((name) => name.startsWith('Kavita'))).toEqual([]);
  expect(entries).toHaveLength(4);
  for (const entry of entries) {
    const path = testInfo.outputPath(entry.name);
    await writeFile(path, await archive.read(entry));
    expect(run('pdftotext', [path, '-'])).not.toContain('The office will remain closed');
  }
});

const NOBODY = 'No one: leave this page out';

/**
 * A payroll with payslips for Anil Sharma and Meera Das and two for people who are not on the list, which wait
 * for a decision. `employees` are those of the list: a third, Kavita Rao, has no page.
 */
async function twoPagesWait(page: Page, employees: 2 | 3 = 3): Promise<void> {
  const people = [['EMP001', 'Anil Sharma'], ['EMP002', 'Meera Das'], ['EMP003', 'Kavita Rao']].slice(0, employees);
  const payroll = await payrollOf([['EMP001', 'Anil Sharma'], ['EMP002', 'Meera Das'], ['EMP091', 'Vikram Shetty'], ['EMP092', 'Farah Ali']]);
  await openTool(page);
  await choose(page, chooseFiles(page), pdf('payroll.pdf', payroll));
  await drop(page, [listOf(people, ['ID', 'Name'])]);
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByRole('button', { name: 'Leave all 2 out' })).toBeVisible();
}

/** Who each row of the table is about, as its first cell says. */
const whose = async (page: Page): Promise<string[]> => (await shownRows(page)).map(([who]) => who);

test('the filter stays pressed while anything needs a look, and goes off with the last of it', async ({ page }) => {
  await twoPagesWait(page);
  const needsLook = page.getByRole('button', { name: 'Needs a look' });
  const owner = page.getByLabel('This page belongs to');
  const shownHeading = (number: number): Locator => page.getByRole('heading', { name: `Page ${number} of 4`, exact: true });
  await needsLook.click();
  await expect(needsLook).toHaveText(/3$/);
  expect(await whose(page)).toEqual(['No one yet', 'No one yet', 'Kavita Rao']);

  // The first of the two that wait: the other is next.
  await owner.selectOption({ label: NOBODY });
  await expect(shownHeading(4)).toBeVisible();
  await expect(needsLook).toHaveText(/2$/);
  await expect(needsLook).toHaveAttribute('aria-pressed', 'true');
  expect(await whose(page)).toEqual(['No one yet', 'Kavita Rao']);

  // The last that waits, given to one whose row needs no look: the employee without a page is still counted.
  await owner.focus();
  await owner.selectOption({ label: 'Anil Sharma (EMP001)' });
  await expect(needsLook).toHaveText(/1$/);
  await expect(needsLook).toHaveAttribute('aria-pressed', 'true');
  expect(await whose(page)).toEqual(['Kavita Rao']);
  // The page stays on show, with the keys on it, to be looked at again or given to someone else.
  await expect(shownHeading(4)).toBeVisible();
  await expect(owner.locator('option:checked')).toHaveText('Anil Sharma (EMP001)');
  await expect(owner).toBeFocused();
  await expect(grid(page).locator('[aria-selected="true"]')).toHaveCount(0);

  // Given to the one who had none: nothing needs a look, and the whole table is back.
  await owner.selectOption({ label: 'Kavita Rao (EMP003)' });
  await expect(needsLook).toHaveText(/0$/);
  await expect(needsLook).toBeDisabled();
  await expect(needsLook).toHaveAttribute('aria-pressed', 'false');
  expect(await whose(page)).toEqual(['Anil Sharma', 'Meera Das', 'Left out', 'Kavita Rao']);
  await expect(grid(page).getByRole('row', { name: 'Kavita Rao' })).toHaveAttribute('aria-selected', 'true');

  // Taken from her again, she is counted again, and the filter does not come back by itself.
  await owner.selectOption({ label: NOBODY });
  await expect(needsLook).toHaveText(/1$/);
  await expect(needsLook).toHaveAttribute('aria-pressed', 'false');
  expect(await whose(page)).toEqual(['Anil Sharma', 'Meera Das', 'Left out', 'Left out', 'Kavita Rao']);
});

test('with every waiting page left out at once, the filter keeps to the rows it still counts', async ({ page }) => {
  await twoPagesWait(page);
  const needsLook = page.getByRole('button', { name: 'Needs a look' });
  await needsLook.click();
  await page.getByRole('button', { name: 'Leave all 2 out' }).click();

  await expect(needsLook).toHaveText(/1$/);
  await expect(needsLook).toHaveAttribute('aria-pressed', 'true');
  expect(await whose(page)).toEqual(['Kavita Rao']);
  // The page that was on show still is, left out.
  await expect(page.getByLabel('This page belongs to').locator('option:checked')).toHaveText(NOBODY);
  // A press lets go of the filter, and of a page whose row the table then lacks, and not otherwise.
  await needsLook.click();
  await expect(needsLook).toHaveAttribute('aria-pressed', 'false');
  expect(await whose(page)).toHaveLength(5);
  await expect(page.getByRole('heading', { name: 'Page 3 of 4', exact: true })).toBeVisible();
  await needsLook.click();
  await expect(page.getByText('Choose a row of the table to see its page here, large enough to read.')).toBeVisible();
});

test('a filter that “Leave all” leaves with nothing goes off, and does not come back by itself', async ({ page }) => {
  await twoPagesWait(page, 2);
  const needsLook = page.getByRole('button', { name: 'Needs a look' });
  await needsLook.click();
  await page.getByRole('button', { name: 'Leave all 2 out' }).click();
  await expect(needsLook).toHaveText(/0$/);
  await expect(needsLook).toHaveAttribute('aria-pressed', 'false');
  expect(await whose(page)).toHaveLength(4);

  await grid(page).getByRole('row', { name: 'Meera Das' }).click();
  await page.getByLabel('This page belongs to').selectOption({ label: NOBODY });
  await expect(needsLook).toHaveText(/1$/);
  await expect(needsLook).toHaveAttribute('aria-pressed', 'false');
  expect(await whose(page)).toHaveLength(5);
});

test('pages that are gone through twice are counted again under other words', async ({ page }) => {
  await openTool(page);
  await choose(page, chooseFiles(page), [pdf('payroll.pdf', await payrollOf(staffOf(400))), pdf('letter.pdf', await letterTo('Worker 0007'))]);
  await drop(page, [listOf(staffOf(400), ['ID', 'Name'])]);
  await expect(page.getByText('400 employees read from this list.')).toBeVisible();
  await page.evaluate(() => {
    const labels: string[] = [];
    Reflect.set(window, 'labels', labels);
    new MutationObserver(() => {
      const label = document.querySelector('.side-actions .progress-text > span')?.textContent ?? '';
      if (label !== '' && labels.at(-1) !== label) labels.push(label);
    }).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  await page.getByRole('button', { name: 'Find payslips' }).click();

  await expect(page.getByText(/payslips found for 400 employees\./)).toBeVisible();
  expect(await page.evaluate(() => Reflect.get(window, 'labels'))).toEqual(['Finding payslips', 'Checking what was found']);
});

test('files of two pay periods are split one period at a time, unless the visitor says otherwise', async ({ page }) => {
  await openTool(page);
  const november = pdf('November.pdf', readFileSync(NOVEMBER));
  await choose(page, chooseFiles(page), [LAKSHMI, IYER, november]);
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();

  const pdfs = pdfStep(page);
  await expect(pdfs.getByText('These PDFs are for 2 pay periods: October 2026 (2 files: Lakshmi.pdf and S. K. Iyer.pdf) and November 2026 (1 file: November.pdf).')).toBeVisible();
  const find = page.getByRole('button', { name: 'Find payslips' });
  await expect(find).toBeDisabled();
  await expect(page.getByText('The PDFs are for different pay periods. Choose one in step 1 first.')).toBeVisible();
  await expect(page.getByLabel('Pay period')).toHaveValue('Oct2026');

  await pdfs.getByRole('button', { name: 'They are all for one period' }).click();
  await expect(find).toBeEnabled();
  await expect(pdfs.getByText(/pay periods/)).toHaveCount(0);

  // Another month asks again, and a period typed for one month goes with its files.
  await page.getByRole('button', { name: 'Start over' }).click();
  await choose(page, chooseFiles(page), [LAKSHMI, IYER, november]);
  await page.getByLabel('Pay period').fill('October');
  await pdfs.getByRole('button', { name: 'Keep only November 2026' }).click();
  await expect(pdfs.getByText('November.pdf', { exact: true })).toBeVisible();
  await expect(pdfs.getByText(/, 14 pages$/)).toBeVisible();
  await expect(page.getByLabel('Pay period')).toHaveValue('Nov2026');
  await expect(pdfs.getByText('2 files for other pay periods were taken out of this job. Add them again when you split those periods.')).toBeVisible();
  await addMore(page, PRIYA);
  await expect(pdfs.getByText(/taken out/)).toHaveCount(0);
});

test('any of many pay periods can be kept', async ({ page }) => {
  await openTool(page);
  const months = ['October 2026', 'October 2026', 'September 2026', 'August 2026', 'July 2026', 'June 2026'];
  const files = await Promise.all(months.map(async (month, index) => pdf(`${index}.pdf`, await payrollOf([staffOf(6)[index]], month))));
  await choose(page, chooseFiles(page), files);
  const pdfs = pdfStep(page);
  await expect(pdfs.getByText(/^These PDFs are for 5 pay periods: October 2026 \(2 files: 0\.pdf and 1\.pdf\), .* and 2 more\.$/)).toBeVisible();
  // The three with most files have a button in view, and the others one in the list of all.
  await expect(pdfs.getByRole('button', { name: /^Keep only/ })).toHaveCount(3);
  await pdfs.getByText('All 5 pay periods', { exact: true }).click();
  await expect(pdfs.getByRole('button', { name: /^Keep only/ })).toHaveCount(5);
  await pdfs.getByRole('button', { name: 'Keep only June 2026' }).click();
  await expect(pdfs.getByText('5.pdf', { exact: true })).toBeVisible();
  await expect(pdfs.getByText('5 files for other pay periods were taken out of this job. Add them again when you split those periods.')).toBeVisible();
});

test('a PDF of the visitor’s own takes the place of the sample, its list included', async ({ page }) => {
  await openTool(page);
  await page.getByRole('button', { name: 'Try a sample payroll' }).click();
  await expect(page.getByText('6 payslips found for 6 employees.')).toBeVisible();

  const pdfs = pdfStep(page);
  await addMore(page, [LAKSHMI, IYER]);
  await expect(pdfs.getByText('2 PDFs', { exact: true })).toBeVisible();
  await expect(pdfs.getByText('Sample payroll.pdf')).toHaveCount(0);
  await expect(page.getByText('Sample employee list.xlsx')).toHaveCount(0);
  // The next ones join them.
  await addMore(page, PRIYA);
  await expect(pdfs.getByText('3 PDFs', { exact: true })).toBeVisible();
});

test('a choice to leave payslips unlocked goes with the list it was made for', async ({ page }) => {
  await openTool(page);
  await choose(page, chooseFiles(page), [LAKSHMI, IYER, RAMESH]);
  // Lakshmi has no password in the first list. In the second Ramesh Kumar has none, and stands in the same row.
  const without = (gap: string): string[][] => {
    const others = [PEOPLE[0], PEOPLE[1], PEOPLE[4]].filter(([, name]) => name !== gap);
    const [id, name] = PEOPLE.find((person) => person[1] === gap) ?? [];
    return [[id, name, ''], ...others];
  };
  await drop(page, [listOf(without('Lakshmi'))]);
  await lockWithLicence(page);
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await page.getByRole('checkbox', { name: 'Leave this payslip unlocked' }).check();
  await expect(page.getByText('3 payslips will be written: 2 locked, 1 unlocked on purpose.')).toBeVisible();

  await choose(page, page.getByRole('button', { name: 'Open another list' }), listOf(without('Ramesh Kumar'), undefined, 'corrected.csv'));
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('Ramesh Kumar (EMP001) has no password in the list.')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: 'Leave this payslip unlocked' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeDisabled();
});

test.describe('the notice of a finished split', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const what of ['plain', 'locked'] as const) {
    test(`is wholly in view over the button after a ${what} download of ten files`, async ({ page }) => {
      const staff = staffOf(10);
      await openTool(page);
      await choose(page, chooseFiles(page), await Promise.all(staff.map(async (person) => pdf(`${person[1]}.pdf`, await payrollOf([person])))));
      await drop(page, [listOf(staff)]);
      await page.getByRole('button', { name: 'Find payslips' }).click();
      await expect(page.getByText('10 payslips found for 10 employees.', { exact: true })).toBeVisible();
      // With a page on show, as a visitor checks one, the window is scrolled down to the table.
      await grid(page).getByRole('row', { name: 'Worker 0001' }).click();
      await expect(page.getByRole('img', { name: 'Page 1 of Worker 0001.pdf' })).toBeVisible();
      if (what === 'locked') await lockWithLicence(page);
      const downloading = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Split and download' }).click();
      await downloading;
      const again = page.getByRole('button', { name: 'Download again' });
      await expect(page.locator('.side-outcome')).toBeInViewport({ ratio: 1 });
      await expect(again).toBeInViewport({ ratio: 1 });

      // The settings end with 20 pixels under it, however far they had to be scrolled.
      const under = (): Promise<number> =>
        again.evaluate((button) => {
          const notice = button.closest('.side-outcome')?.getBoundingClientRect().bottom ?? Number.NaN;
          return Math.round((button.closest('.side-scroll')?.getBoundingClientRect().bottom ?? Number.NaN) - notice);
        });
      await expect.poll(under).toBe(20);
      await still(page);
      expect(await under()).toBe(20);
    });
  }
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 780 } });

  test('what takes files out is for a finger, and a long list shows that it goes on', async ({ page }) => {
    await openTool(page);
    const single = async (person: string[]) => pdf(`${person[1]}.pdf`, await payrollOf([person]));
    const cut = (name: string) => pdf(name, IYER.buffer.subarray(0, 9000));
    await choose(page, chooseFiles(page), [
      ...(await Promise.all(staffOf(12).map(single))),
      pdf('November.pdf', readFileSync(NOVEMBER)),
      ...['a', 'b', 'c', 'd'].map((name) => cut(`Cut ${name}.pdf`)),
    ]);
    await allRead(page);
    const pdfs = pdfStep(page);
    await pdfs.getByText('Files in this job', { exact: true }).click();

    // The last row in view is cut, which says that there are more.
    const shown = await page.getByRole('list', { name: 'The PDFs of this job' }).evaluate((list) => {
      const { bottom } = list.getBoundingClientRect();
      const rows = [...list.children].map((row) => row.getBoundingClientRect());
      return { whole: rows.filter((row) => row.bottom <= bottom).length, cut: rows.filter((row) => row.top < bottom - 8 && row.bottom > bottom + 8).length };
    });
    expect(shown).toEqual({ whole: 9, cut: 1 });

    // Not every engine takes a browser with a touch screen for one that is worked with a finger.
    if (!(await page.evaluate(() => matchMedia('(pointer: coarse)').matches))) return;
    const measure = (found: string) => pdfs.locator(found).evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height));
    for (const target of ['.payslip-files li', '.payslip-files li > button', 'summary', '.notice-actions > button']) {
      const heights = await measure(target);
      expect(heights.length, target).toBeGreaterThan(1);
      expect(Math.round(Math.min(...heights)), target).toBeGreaterThanOrEqual(44);
    }
    const cross = await pdfs.locator('.payslip-files li > button').first().boundingBox();
    expect(Math.round(cross?.width ?? 0)).toBeGreaterThanOrEqual(44);
    const answers = pdfs.locator('.notice-actions').filter({ hasText: 'They are all for one period' });
    expect(await answers.evaluate((row) => getComputedStyle(row).columnGap)).toBe('12px');
  });
});

test.describe('on the narrowest phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('a long file name leaves room for the button that takes the file out', async ({ page }) => {
    await openTool(page);
    const long = `${'Venkata Satyanarayana Subrahmanyam Chandrasekhara '.repeat(2)}Rao.pdf`;
    await choose(page, chooseFiles(page), [pdf(long, IYER.buffer), LAKSHMI]);
    const takeOut = page.getByRole('button', { name: `Take ${long} out` });
    await takeOut.scrollIntoViewIfNeeded();
    await expect(takeOut).toBeInViewport({ ratio: 1 });
    await takeOut.press('Enter');
    // One file is left, which has no such button, and the focus goes to the one that adds more.
    await expect(pdfStep(page).getByText('Lakshmi.pdf', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add more' })).toBeFocused();
  });
});
