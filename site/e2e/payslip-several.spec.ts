import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readSpreadsheet } from '@odt/sheets';
import { openZip } from '@odt/zip';
import type { Locator, Page } from '@playwright/test';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

/**
 * PayslipSplit with several PDFs in one job. The payslips are the files that TallyPrime's Export wrote,
 * one for each employee, for an invented company: see packages/payslip/tests/tally-files.test.ts.
 */
const engineFixture = (name: string): Buffer =>
  readFileSync(fileURLToPath(new URL(`../../packages/payslip/tests/fixtures/${name}`, import.meta.url)));

const fixture = (name: string): string => fileURLToPath(new URL(`./fixtures/payslip/${name}`, import.meta.url));
/** One PDF with the payslips of another company for November: 14 pages. */
const NOVEMBER = fixture('payroll.pdf');

interface Upload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const pdf = (name: string, buffer: Buffer): Upload => ({ name, mimeType: 'application/pdf', buffer });
const RAMESH = pdf('Ramesh Kumar.pdf', engineFixture('from-tally.pdf'));
const [LAKSHMI, NARAYANAN, PRIYA, IYER] = ['Lakshmi', 'Lakshmi Narayanan', 'Priya Nair-Menon', 'S. K. Iyer'].map((name) =>
  pdf(`${name}.pdf`, engineFixture(`tally/${name}.pdf`)),
);
/** The payslips of Maria D'Souza, Ramesh Kumar, Ramesh Kumar Singh and Venkata ... Rao, in this order. */
const FOUR = engineFixture('from-tally-joined.pdf');

const PEOPLE = [
  ['EMP001', 'Ramesh Kumar', 'RK-pan-1'],
  ['EMP003', 'Lakshmi', 'LL-pan-3'],
  ['EMP004', 'Lakshmi Narayanan', 'LN-pan-4'],
  ['EMP006', 'Priya Nair-Menon', 'PN-pan-6'],
  ['EMP007', 'S. K. Iyer', 'SI-pan-7'],
];
const listOf = (people: readonly string[][], headers = ['Emp Code', 'Employee Name', 'PAN']): Upload => ({
  name: 'employees.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from([headers, ...people].map((row) => row.join(',')).join('\r\n'), 'utf8'),
});

async function openTool(page: Page): Promise<void> {
  await page.goto('/payslip-splitter/');
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

async function choose(page: Page, opener: Locator, files: Upload | Upload[] | string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(files);
}

async function addMore(page: Page, files: Upload | Upload[]): Promise<void> {
  await page.getByRole('button', { name: 'Add more' }).click();
  await choose(page, page.getByRole('menuitem', { name: 'Files' }), files);
}

/** Drops files anywhere on the page, as a visitor drops them on the workspace. */
async function drop(page: Page, files: readonly Upload[]): Promise<void> {
  const carried = files.map(({ name, mimeType, buffer }) => ({ name, mimeType, base64: buffer.toString('base64') }));
  const dataTransfer = await page.evaluateHandle((carried) => {
    const data = new DataTransfer();
    for (const { name, mimeType, base64 } of carried) {
      data.items.add(new File([Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))], name, { type: mimeType }));
    }
    return data;
  }, carried);
  await page.dispatchEvent('body', 'drop', { dataTransfer });
}

const step = (page: Page, name: string): Locator => page.getByRole('region', { name });
const filesInJob = (page: Page): Locator => page.getByRole('list', { name: 'The PDFs of this job' }).getByRole('listitem');
const grid = (page: Page): Locator => page.getByRole('grid', { name: 'Who gets which pages' });
/** What the table says, row by row, without its heading. */
async function shownRows(page: Page): Promise<string[][]> {
  const rows = await grid(page).getByRole('row').evaluateAll((drawn) =>
    drawn.map((row) => Array.from(row.querySelectorAll('[role=gridcell]'), (cell) => cell.textContent?.trim() ?? '')),
  );
  return rows.slice(1);
}

const run = (tool: string, args: readonly string[]): string => execFileSync(tool, args, { encoding: 'utf8' });
const opensWith = (path: string, password: string): boolean => spawnSync('qpdf', [`--password=${password}`, '--check', path]).status === 0;

test('payslips that came one to a file are named and locked in one job', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await openTool(page);

  // Some by the file dialog, the others and the list dropped on the workspace.
  await choose(page, page.getByRole('button', { name: 'Choose files' }), [RAMESH, NARAYANAN, LAKSHMI]);
  const pdfs = step(page, 'Payroll PDFs');
  await expect(pdfs.getByText('3 PDFs', { exact: true })).toBeVisible();
  await expect(pdfs.getByText(/, 3 pages$/)).toBeVisible();
  await expect(filesInJob(page)).toHaveText([/^Lakshmi\.pdf1 page/, /^Lakshmi Narayanan\.pdf1 page/, /^Ramesh Kumar\.pdf1 page/]);
  await drop(page, [IYER, listOf(PEOPLE), PRIYA]);
  await expect(pdfs.getByText('5 PDFs', { exact: true })).toBeVisible();
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();

  // One is taken out, which leaves the focus with the next, and is then added again.
  await page.getByRole('button', { name: 'Take Priya Nair-Menon.pdf out' }).click();
  await expect(pdfs.getByText('4 PDFs', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Take Ramesh Kumar.pdf out' })).toBeFocused();
  await addMore(page, PRIYA);
  await expect(pdfs.getByText('5 PDFs', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('5 payslips found for 5 employees.', { exact: true })).toBeVisible();
  await expect(grid(page).getByRole('columnheader')).toHaveText(['Employee', 'ID', 'From', 'Matched by', 'File name', 'To check']);
  const order = [1, 2, 3, 0, 4].map((row) => PEOPLE[row]);
  expect(await shownRows(page)).toEqual(
    order.map(([id, name]) => [name, id, `${name}.pdf`, 'ID and name', `${name.replaceAll(' ', '_')}_Oct2026.pdf`, '']),
  );

  // The page on show says which file it is from.
  await grid(page).getByRole('row', { name: 'Lakshmi Narayanan' }).click();
  await expect(page.getByRole('heading', { name: 'Lakshmi Narayanan.pdf' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Page 1 of Lakshmi Narayanan.pdf' })).toBeVisible();
  await grid(page).getByRole('row', { name: 'S. K. Iyer' }).click();
  await expect(page.getByRole('img', { name: 'Page 1 of S. K. Iyer.pdf' })).toBeVisible();

  await page.getByRole('switch', { name: 'Lock each payslip with the employee’s own password' }).check();
  await page.getByRole('button', { name: 'Enter a licence key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox', { name: 'Licence key' }).fill(await mintTestLicence(['all'], 'month'));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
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

test('a folder is taken whole: the payslips in it and the list beside them', async ({ page }, testInfo) => {
  const folder = testInfo.outputPath('Payroll');
  for (const [month, files] of [['October', [RAMESH, LAKSHMI]], ['October corrected', [pdf('Lakshmi.pdf', FOUR)]]] as const) {
    await mkdir(join(folder, month), { recursive: true });
    for (const { name, buffer } of files) await writeFile(join(folder, month, name), buffer);
  }
  await writeFile(join(folder, 'employees.csv'), listOf(PEOPLE).buffer);

  await openTool(page);
  await choose(page, page.getByRole('button', { name: 'Choose a folder' }), folder);
  await expect(step(page, 'Payroll PDFs').getByText('3 PDFs', { exact: true })).toBeVisible();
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

  await choose(page, page.getByRole('button', { name: 'Choose files' }), [
    LAKSHMI,
    pdf('Lakshmi (1).pdf', LAKSHMI.buffer),
    pdf('Damaged one.pdf', RAMESH.buffer.subarray(0, 9000)),
    pdf('Damaged two.pdf', PRIYA.buffer.subarray(0, 9000)),
    pdf('locked.pdf', readFileSync(locked)),
    pdf('letter.pdf', Buffer.from('Dear Sir or Madam')),
    pdf('scan.pdf', readFileSync(fixture('scanned.pdf'))),
    pdf('payroll.pdf', FOUR),
  ]);
  const pdfs = step(page, 'Payroll PDFs');
  await expect(pdfs.getByText('2 PDFs', { exact: true })).toBeVisible();
  await expect(pdfs.getByText(/, 5 pages$/)).toBeVisible();
  for (const said of [
    'Damaged one.pdf and Damaged two.pdf are damaged and cannot be read.',
    'locked.pdf is protected with a password.',
    'letter.pdf is not a PDF.',
    'scan.pdf is a scan.',
    'Lakshmi (1).pdf is a copy of Lakshmi.pdf.',
  ]) {
    await expect(pdfs.getByText(said, { exact: true })).toBeVisible();
  }
  await pdfs.getByRole('button', { name: 'Take them out' }).click();
  await expect(pdfs.getByText(/^Damaged one/)).toHaveCount(0);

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
    ['EMP003', 'Lakshmi.pdf'],
    ['EMP008', 'payroll.pdf, page 1'],
    ['EMP001', 'payroll.pdf, page 2'],
    ['EMP002', 'payroll.pdf, page 3'],
    ['EMP009', 'payroll.pdf, page 4'],
  ]);
  await grid(page).getByRole('row', { name: 'Ramesh Kumar Singh' }).click();
  await expect(page.getByRole('heading', { name: 'Page 3 of 4 in payroll.pdf' })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Page 3 of payroll.pdf' })).toBeVisible();
});

test('a payslip whose file is named after somebody missing from the list waits for a decision', async ({ page }) => {
  await openTool(page);
  await choose(page, page.getByRole('button', { name: 'Choose files' }), [LAKSHMI, NARAYANAN, IYER]);
  await expect(page.getByText('3 PDFs', { exact: true })).toBeVisible();
  // The list has names and no IDs, and Lakshmi Narayanan is not on it.
  await drop(page, [listOf([['Lakshmi'], ['S. K. Iyer']], ['Name'])]);
  await expect(page.getByText('2 employees read from this list.')).toBeVisible();
  await page.getByRole('button', { name: 'Find payslips' }).click();

  await expect(page.getByText('2 payslips found for 2 employees. 1 page needs a look.', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Lakshmi Narayanan.pdf' })).toBeVisible();
  await expect(grid(page).getByText('Matches Lakshmi, but the file is named after someone else.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeDisabled();
  await page.getByLabel('This page belongs to').selectOption({ label: 'No one: leave this page out' });
  await expect(page.getByText('2 payslips will be written, one PDF for each employee.')).toBeVisible();
});

test('files of two pay periods are split one period at a time, unless the visitor says otherwise', async ({ page }) => {
  await openTool(page);
  const november = pdf('November.pdf', readFileSync(NOVEMBER));
  await choose(page, page.getByRole('button', { name: 'Choose files' }), [LAKSHMI, IYER, november]);
  await expect(page.getByText('3 PDFs', { exact: true })).toBeVisible();
  await drop(page, [listOf(PEOPLE)]);
  await expect(page.getByText('5 employees read from this list.')).toBeVisible();

  const pdfs = step(page, 'Payroll PDFs');
  await expect(pdfs.getByText('These PDFs are for 2 pay periods: October 2026 (2 files) and November 2026 (1 file).')).toBeVisible();
  const find = page.getByRole('button', { name: 'Find payslips' });
  await expect(find).toBeDisabled();
  await expect(page.getByText('The PDFs are for different pay periods. Choose one in step 1 first.')).toBeVisible();
  await expect(page.getByLabel('Pay period')).toHaveValue('Oct2026');

  await pdfs.getByRole('button', { name: 'They are all for one period' }).click();
  await expect(find).toBeEnabled();
  await expect(pdfs.getByText(/pay periods/)).toHaveCount(0);

  // Another month asks again, and a period typed for one month goes with its files.
  await page.getByRole('button', { name: 'Start over' }).click();
  await choose(page, page.getByRole('button', { name: 'Choose files' }), [LAKSHMI, IYER, november]);
  await page.getByLabel('Pay period').fill('October');
  await pdfs.getByRole('button', { name: 'Keep only November 2026' }).click();
  await expect(pdfs.getByText('November.pdf', { exact: true })).toBeVisible();
  await expect(pdfs.getByText(/, 14 pages$/)).toBeVisible();
  await expect(page.getByLabel('Pay period')).toHaveValue('Nov2026');
});

test('a PDF of the visitor’s own takes the place of the sample’s', async ({ page }) => {
  await openTool(page);
  await page.getByRole('button', { name: 'Try a sample payroll' }).click();
  await expect(page.getByText('6 payslips found for 6 employees.')).toBeVisible();

  const pdfs = step(page, 'Payroll PDFs');
  await addMore(page, [LAKSHMI, IYER]);
  await expect(pdfs.getByText('2 PDFs', { exact: true })).toBeVisible();
  await expect(pdfs.getByText('Sample payroll.pdf')).toHaveCount(0);
  // The next ones join them.
  await addMore(page, PRIYA);
  await expect(pdfs.getByText('3 PDFs', { exact: true })).toBeVisible();
});

test.describe('on the narrowest phone', () => {
  test.use({ viewport: { width: 320, height: 640 } });

  test('a long file name leaves room for the button that takes the file out', async ({ page }) => {
    await openTool(page);
    const long = `${'Venkata Satyanarayana Subrahmanyam Chandrasekhara '.repeat(2)}Rao.pdf`;
    await choose(page, page.getByRole('button', { name: 'Choose files' }), [pdf(long, IYER.buffer), LAKSHMI]);
    const takeOut = page.getByRole('button', { name: `Take ${long} out` });
    await takeOut.scrollIntoViewIfNeeded();
    await expect(takeOut).toBeInViewport({ ratio: 1 });
    await takeOut.click();
    // One file is left, which has no such button, and the focus goes to the one that adds more.
    await expect(step(page, 'Payroll PDFs').getByText('Lakshmi.pdf', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Add more' })).toBeFocused();
  });
});
