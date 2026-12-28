import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analysePayslips, buildPayslips, readPayrollPdf } from '@odt/payslip';
import type { BuildResult, EmployeeList } from '@odt/payslip';
import { listPages } from '@odt/payslip/plan';
import { readSpreadsheet, writeXlsx } from '@odt/sheets';
import { openZip } from '@odt/zip';
import type { ZipArchive } from '@odt/zip';
import type { Download, FileChooser, Locator, Page, TestInfo } from '@playwright/test';
import { MATCHED_BY } from '../src/tools/payslip/words';
import { mintTestLicence } from './helpers/licence';
import { patience } from './helpers/patience';
import { addMore, grid, listOf, pdfOf, shownRows } from './helpers/payslip-job';
import { expect, test } from './helpers/test';

/** The payroll made by fixtures/payslip/make-fixtures.py, as it writes it down in payroll.json. */
interface Truth {
  headers: string[];
  /** The list as the site reads it: a date of birth arrives as YYYY-MM-DD. */
  rows: string[][];
  idColumn: number;
  nameColumn: number;
  panColumn: number;
  birthColumn: number;
  /** The employee every page belongs to: a cover page, then a payslip each, the fourth of two pages. */
  pages: (number | null)[];
}

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const fixture = (name: string): string => fileURLToPath(new URL(`./fixtures/payslip/${name}`, import.meta.url));

const truth: Truth = JSON.parse(readFileSync(fixture('payroll.json'), 'utf8'));
const list: EmployeeList = {
  headers: truth.headers,
  rows: truth.rows,
  idColumn: truth.idColumn,
  nameColumn: truth.nameColumn,
};
const IDS = truth.rows.map((row) => row[truth.idColumn]);
const NAMES = truth.rows.map((row) => row[truth.nameColumn]);
const payrollBytes = readFileSync(fixture('payroll.pdf'));
const payroll = new Blob([payrollBytes], { type: 'application/pdf' });
/** The payroll as a job of one file, as an analysis hands it on to a build. */
const files = [
  {
    name: 'payroll.pdf',
    pageCount: truth.pages.length,
    firstPage: 0,
    digest: createHash('sha256').update(payrollBytes).digest('hex'),
    pdf: payroll,
  },
];
const PATTERN = '{name}_{period}.pdf';
const PERIOD = 'Nov2026';
const LEFT_OUT = 'No one: leave this page out';

/** Runs a command-line tool and returns what it printed. */
const run = (tool: string, args: readonly string[]): string => execFileSync(tool, args, { encoding: 'utf8' });

/** The rows of a list with another PAN for some employees: '' for none at all. */
function withPans(rows: readonly string[][], pans: Readonly<Record<number, string>>): string[][] {
  return rows.map((row, index) => row.map((text, column) => (column === truth.panColumn ? (pans[index] ?? text) : text)));
}

/** A list as a CSV file to add. */
function csvList(rows: readonly string[][], headers: readonly string[]) {
  const text = [headers, ...rows].map((line) => line.join(',')).join('\r\n');
  return { name: 'employees.csv', mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') };
}

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Opens the tool and waits until its screen answers: a press that comes before that is lost. */
async function openTool(page: Page): Promise<void> {
  await page.goto('/payslip-splitter/');
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

/** Presses what opens the file dialog and picks `files` in it. */
async function addFile(page: Page, opener: Locator, files: Parameters<FileChooser['setFiles']>[0]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(files);
}

/** The button of whichever drop zone is waiting: the panel the page opens with, then the list's. */
const chooseFile = (page: Page): Locator => page.getByRole('button', { name: /^Choose (files|a file)$/ });

/** Waits until the payroll PDF has been read: all its pages are counted, and the bar that counts them too is gone. */
async function pdfRead(page: Page, timeout?: number): Promise<void> {
  const pdfs = page.getByRole('region', { name: 'Payroll PDFs' });
  await expect(pdfs.getByText(/, [\d,]+ pages,?$/)).toBeVisible({ timeout });
  await expect(pdfs.getByRole('progressbar')).toHaveCount(0);
}

/** Adds the payroll PDF and an employee list, and waits until both have been read. */
async function addBoth(page: Page, employees: Parameters<FileChooser['setFiles']>[0] = fixture('employees.xlsx')): Promise<void> {
  await addFile(page, chooseFile(page), fixture('payroll.pdf'));
  await pdfRead(page);
  await addFile(page, chooseFile(page), employees);
  await expect(page.getByText(`${truth.rows.length} employees read from this list.`)).toBeVisible();
}

/** Finds the payslips and leaves the cover page out, which is all this payroll asks to be decided. */
async function findAndDecide(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await page.getByLabel('This page belongs to').selectOption({ label: LEFT_OUT });
  await expect(page.getByText('12 payslips found for 12 employees.', { exact: true })).toBeVisible();
}

async function split(page: Page): Promise<Download> {
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Split and download' }).click();
  return downloading;
}

/** Opens a downloaded ZIP and unpacks it into a folder of the test's own. */
async function unpack(download: Download, testInfo: TestInfo, folder: string): Promise<{ archive: ZipArchive; dir: string }> {
  const archive = await openZip(new Blob([await readFile(await download.path())]));
  const dir = testInfo.outputPath(folder);
  await mkdir(dir, { recursive: true });
  for (const entry of archive.entries) await writeFile(join(dir, entry.name), await archive.read(entry));
  return { archive, dir };
}

const entryNames = (archive: ZipArchive): string[] => archive.entries.map((entry) => entry.name);

async function summaryRows(archive: ZipArchive): Promise<string[][]> {
  const [summary] = await readSpreadsheet(await archive.blob('_summary.xlsx'), '_summary.xlsx');
  return summary.rows;
}

/** How many pages poppler counts in a PDF, opened with `password` when it is locked. */
function pageCount(path: string, password?: string): number {
  const info = run('pdfinfo', [...(password === undefined ? [] : ['-upw', password]), path]);
  return Number(/^Pages:\s+(\d+)/m.exec(info)?.[1]);
}

/** The employee IDs that poppler reads in a PDF's text. */
function idsIn(path: string, password?: string): string[] {
  const text = run('pdftotext', [...(password === undefined ? [] : ['-upw', password]), '-layout', path, '-']);
  const words = new Set(text.split(/\s+/));
  return IDS.filter((id) => words.has(id));
}

/** Whether qpdf can open a PDF with `password`. */
const opensWith = (path: string, password: string): boolean =>
  spawnSync('qpdf', [`--password=${password}`, '--check', path]).status === 0;

/** Whether a PDF asks for a password before it opens. */
const asksForPassword = (path: string): boolean => spawnSync('qpdf', ['--requires-password', path]).status === 0;

/** What the engine, run here in Node, writes for the payroll with its cover page left out. */
function engineBuild(employees: EmployeeList = list): Promise<BuildResult> {
  return buildPayslips({ files, list: employees, assignment: truth.pages, fileName: PATTERN, period: PERIOD });
}

/** How much of a drawn page is ink: the dark pixels of the picture, shrunk to 400 across. */
function inkIn(picture: Locator): Promise<number> {
  return picture.evaluate(async (image: HTMLImageElement) => {
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = Math.round((400 * image.naturalHeight) / image.naturalWidth);
    const context = canvas.getContext('2d');
    if (context === null) return 0;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let dark = 0;
    for (let at = 0; at < data.length; at += 4) if (data[at] < 160) dark++;
    return dark;
  });
}

/** Enters the key of a one-month plan through the panel that asks for one. */
async function enterLicence(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Enter a licence key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox', { name: 'Licence key' }).fill(await mintTestLicence(['all'], 'month'));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

const lockSwitch = (page: Page): Locator => page.getByRole('switch', { name: 'Lock each payslip with the employee’s own password' });

test('a split goes from the PDF and the list to a checked download', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  const analysis = await analysePayslips({ files: [{ name: 'payroll.pdf', reading: await readPayrollPdf(payroll) }], list });
  const built = await engineBuild();
  const fileOf = new Map(built.files.map((file) => [file.employee, file]));

  await openTool(page);
  await addBoth(page);

  // The columns are guessed from the headings, and a password is never shown whole.
  for (const [label, heading] of [
    ['Name', 'Employee Name'],
    ['Employee ID', 'Emp Code'],
    ['Password', 'PAN'],
  ]) {
    await expect(page.getByLabel(label, { exact: true }).locator('option:checked')).toHaveText(heading);
  }
  await expect(page.getByRole('switch', { name: 'The first row holds the column titles' })).toBeChecked();
  await expect(page.getByRole('cell', { name: 'DX••••••••' })).toBeVisible();
  await expect(page.getByText(truth.rows[0][truth.panColumn])).toHaveCount(0);
  await expect(page.getByText('For example Ramesh_Kumar_Nov2026.pdf')).toBeVisible();

  await page.getByRole('button', { name: 'Find payslips' }).click();

  // The sentence and the table say what the engine itself finds, run here in Node.
  const waiting = analysis.pages.flatMap(({ employee }, index) => (employee === null ? [index] : []));
  expect(waiting).toEqual([0]);
  await expect(
    page.getByText(`${fileOf.size} payslips found for ${truth.rows.length} employees. 1 page needs a look.`, { exact: true }),
  ).toBeVisible();
  const expected = [
    ['No one yet', '', '1', '', '', 'Matches no one on the list.'],
    ...[...fileOf.values()]
      .sort((a, b) => a.pages[0] - b.pages[0])
      .map(({ employee, pages, fileName }) => {
        const reason = analysis.pages[pages[0]].reason;
        return [NAMES[employee], IDS[employee], listPages(pages, files), reason === null ? '' : MATCHED_BY[reason], fileName, ''];
      }),
  ];
  const rows = page.getByRole('grid', { name: 'Who gets which pages' }).getByRole('row');
  await expect(rows).toHaveCount(expected.length + 1);
  const shown = await rows.evaluateAll((drawn) =>
    drawn.map((row) => Array.from(row.querySelectorAll('[role=gridcell]'), (cell) => cell.textContent?.trim() ?? '')),
  );
  expect(shown.slice(1)).toEqual(expected);

  // The table is as tall as the rows it has room for: the last one in view is not cut, and has one line under it.
  const cut = await page.getByRole('grid', { name: 'Who gets which pages' }).evaluate((element) => {
    const head = element.querySelector('.grid-head')?.getBoundingClientRect().height ?? Number.NaN;
    const row = element.querySelector('[data-row]')?.getBoundingClientRect().height ?? Number.NaN;
    return { row, over: (element.clientHeight - head) % row };
  });
  expect(cut).toEqual({ row: 36, over: 0 });

  // Nothing is written while a page belongs to no one. The page is on show, to decide by.
  const splitButton = page.getByRole('button', { name: 'Split and download' });
  await expect(splitButton).toBeDisabled();
  await expect(page.getByText('1 page still belongs to no one. Decide who gets it in step 3.')).toBeVisible();
  const cover = page.getByRole('img', { name: 'Page 1 of the payroll PDF' });
  await expect(cover).toBeVisible();
  expect(await inkIn(cover)).toBeGreaterThan(50);
  // That is where the keyboard goes, and a ring shows it, though the button was pressed with the mouse.
  await expect(page.getByLabel('This page belongs to')).toBeFocused();
  await expect(page.locator('select:focus-visible')).toHaveCount(1);

  // The filter narrows the table to what needs a look: here that page. Decided, it needs none, and all rows are back.
  const needsLook = page.getByRole('button', { name: 'Needs a look' });
  await expect(needsLook).toHaveText(/1$/);
  await needsLook.click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('No one yet');
  await page.getByLabel('This page belongs to').selectOption({ label: LEFT_OUT });
  await expect(rows).toHaveCount(expected.length + 1);
  await expect(needsLook).toHaveText(/0$/);
  await expect(needsLook).toBeDisabled();
  await expect(needsLook).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByText('12 payslips found for 12 employees.', { exact: true })).toBeVisible();
  await expect(page.getByText('12 payslips will be written, one PDF for each employee.')).toBeVisible();

  // Any row shows its page: with the arrow keys, and page by page for a payslip of two.
  const grid = page.getByRole('grid', { name: 'Who gets which pages' });
  await grid.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('img', { name: 'Page 2 of the payroll PDF' })).toBeVisible();
  await grid.getByRole('row', { name: NAMES[3] }).click();
  await expect(page.getByRole('img', { name: 'Page 5 of the payroll PDF' })).toBeVisible();
  await page.getByRole('button', { name: 'The next page of this payslip' }).click();
  const second = page.getByRole('img', { name: 'Page 6 of the payroll PDF' });
  await expect(second).toBeVisible();
  expect(await inkIn(second)).toBeGreaterThan(50);

  const download = await split(page);
  expect(download.suggestedFilename()).toBe('payslips_Nov2026.zip');
  const { archive, dir } = await unpack(download, testInfo, 'unlocked');
  expect(entryNames(archive)).toEqual(['_summary.xlsx', ...built.files.map((file) => file.fileName)]);
  for (const file of built.files) {
    const path = join(dir, file.fileName);
    expect(pageCount(path)).toBe(file.pages.length);
    expect(idsIn(path)).toEqual([IDS[file.employee]]);
    expect(asksForPassword(path)).toBe(false);
  }
  expect(await summaryRows(archive)).toEqual(await summaryRows(await openZip(built.zip)));

  await expect(page.getByText('payslips_Nov2026.zip was downloaded')).toBeVisible();
  await expect(page.getByText('It holds 12 payslips and a summary sheet that lists them.', { exact: true })).toBeVisible();
  await expect(splitButton).toBeFocused();
  const again = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download again' }).click();
  expect((await again).suggestedFilename()).toBe('payslips_Nov2026.zip');

  // Back at the start, the button that takes the next PDF is where to go on.
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(chooseFile(page)).toBeFocused();
  expect(errors).toEqual([]);
});

test('the names follow the pattern, and a page placed by hand goes into that employee’s file', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  await openTool(page);
  await addBoth(page);
  await page.getByRole('button', { name: 'Find payslips' }).click();

  // The cover page is given to the first employee, whose payslip then has two pages.
  await page.getByLabel('This page belongs to').selectOption({ label: `${NAMES[0]} (${IDS[0]})` });
  const first = page.getByRole('grid', { name: 'Who gets which pages' }).getByRole('row', { name: NAMES[0] }).first();
  await expect(first.getByRole('gridcell').nth(2)).toHaveText('1–2');
  await expect(first.getByRole('gridcell').last()).toHaveText('Page 1 assigned by you.');

  // A pattern the engine would refuse is turned down before anything is written.
  const pattern = page.getByRole('textbox', { name: 'Pattern' });
  await pattern.fill('{surname}_{period}');
  const fault = '{surname} is not a column of the list. Use one of the fields below.';
  await expect(page.getByRole('alert').getByText(fault, { exact: true })).toBeVisible();
  // The line under the button that waits for it says where to put it right.
  await expect(page.getByText('Correct the file name pattern under File names.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeDisabled();

  // Fields go in where the cursor was, and the example follows.
  await pattern.fill('_');
  await pattern.press('Home');
  await pattern.blur();
  await page.getByRole('button', { name: '{id}', exact: true }).click();
  await page.getByRole('button', { name: '{Department}', exact: true }).click();
  await expect(pattern).toHaveValue('{id}{Department}_');
  await pattern.fill('{id} {period}');
  await page.getByLabel('Pay period').fill('November 2026');
  await expect(page.getByText('For example EMP001 November_2026.pdf')).toBeVisible();

  const { archive, dir } = await unpack(await split(page), testInfo, 'by-hand');
  expect(entryNames(archive)).toEqual(['_summary.xlsx', ...IDS.map((id) => `${id} November_2026.pdf`)]);
  expect(pageCount(join(dir, 'EMP001 November_2026.pdf'))).toBe(2);
  expect(pageCount(join(dir, 'EMP004 November_2026.pdf'))).toBe(2);
  expect(pageCount(join(dir, 'EMP002 November_2026.pdf'))).toBe(1);
  expect((await summaryRows(archive))[1].slice(0, 4)).toEqual([NAMES[0], IDS[0], 'EMP001 November_2026.pdf', '1–2']);
  expect(errors).toEqual([]);
});

test('with no pay period the names are written without it, and without the underscore that stood before it', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  const people = [['EMP001', 'Anil Kumar'], ['EMP002', 'Meera Das']];
  // Payslips that name no month.
  const slips = await pdfOf(
    people.map(([id, name]) => ['Acme Mills Private Limited', 'Payslip', `Employee number: ${id}`, `Employee name: ${name}`, 'Net pay 38,400.00']),
  );
  await openTool(page);
  await addFile(page, chooseFile(page), { name: 'payslips.pdf', mimeType: 'application/pdf', buffer: slips });
  await pdfRead(page);
  await addFile(page, chooseFile(page), listOf(people, ['ID', 'Name']));
  const example = page.locator('.payslip-example');
  await expect(example).toHaveText('For example Anil_Kumar.pdf');
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('2 payslips found for 2 employees.', { exact: true })).toBeVisible();
  const named = async (): Promise<string[]> => (await shownRows(page)).map((row) => row[4]);
  await expect(grid(page).getByRole('row')).toHaveCount(3);
  expect(await named()).toEqual(['Anil_Kumar.pdf', 'Meera_Das.pdf']);
  await expect(example).toHaveText('For example Anil_Kumar.pdf');

  const { archive } = await unpack(await split(page), testInfo, 'without-period');
  expect(entryNames(archive)).toEqual(['_summary.xlsx', 'Anil_Kumar.pdf', 'Meera_Das.pdf']);
  expect((await summaryRows(archive)).map((row) => row[2])).toEqual(['File', 'Anil_Kumar.pdf', 'Meera_Das.pdf']);

  // A period that is typed has its place again, wherever the pattern puts it, and leaves no gap when it is cleared.
  const period = page.getByRole('textbox', { name: 'Pay period' });
  const pattern = page.getByRole('textbox', { name: 'Pattern' });
  await period.fill('Nov2026');
  await expect(example).toHaveText('For example Anil_Kumar_Nov2026.pdf');
  await pattern.fill('{period} - {id} - {name}.pdf');
  await expect(example).toHaveText('For example Nov2026 - EMP001 - Anil_Kumar.pdf');
  await period.fill('');
  await expect(example).toHaveText('For example EMP001 - Anil_Kumar.pdf');
  expect(await named()).toEqual(['EMP001 - Anil_Kumar.pdf', 'EMP002 - Meera_Das.pdf']);
  const second = await unpack(await split(page), testInfo, 'period-first');
  expect(entryNames(second.archive)).toEqual(['_summary.xlsx', 'EMP001 - Anil_Kumar.pdf', 'EMP002 - Meera_Das.pdf']);
  expect(errors).toEqual([]);
});

test('a workbook of several sheets lets the visitor choose the one with the employees', async ({ page }) => {
  const errors = watchForErrors(page);
  const text = (header: string) => ({ header, type: 'text' as const });
  const workbook = await writeXlsx([
    { name: 'Read me', columns: [text('Payroll for November 2026')], rows: [['Prepared by the accounts department']] },
    { name: 'Staff', columns: truth.headers.map(text), rows: truth.rows },
  ]);
  await openTool(page);
  await addFile(page, chooseFile(page), fixture('payroll.pdf'));
  await pdfRead(page);
  await addFile(page, chooseFile(page), {
    name: 'payroll-master.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(await workbook.arrayBuffer()),
  });

  // The first sheet is a note: nothing in it names a column, so nothing is guessed.
  const sheet = page.getByLabel('Sheet', { exact: true });
  await expect(sheet.locator('option')).toHaveText(['Read me', 'Staff']);
  await expect(sheet.locator('option:checked')).toHaveText('Read me');
  await expect(page.getByText('Choose the column that holds the name or the employee ID.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Find payslips' })).toBeDisabled();

  await sheet.selectOption({ label: 'Staff' });
  await expect(page.getByText(`${truth.rows.length} employees read from this list.`)).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true }).locator('option:checked')).toHaveText('Employee Name');
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('12 payslips found for 12 employees. 1 page needs a look.', { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('no button puts the password column into the file names, whether the files are locked or not', async ({ page }) => {
  await openTool(page);
  await addBoth(page);
  const offered = page.getByRole('group', { name: 'Fields to put into the pattern' }).getByRole('button');
  // PAN is taken for the password column from its heading, before anyone has asked for a password.
  const withoutPan = ['{name}', '{id}', '{period}', '{Date of Birth}', '{Department}'];
  await expect(offered).toHaveText(withoutPan);
  // Typed by hand it is taken as before while nothing is locked.
  await page.getByRole('textbox', { name: 'Pattern' }).fill('{name}_{PAN}');
  await expect(page.getByText(`For example Ramesh_Kumar_${truth.rows[0][truth.panColumn]}.pdf`)).toBeVisible();

  await lockSwitch(page).check();
  await enterLicence(page);
  await expect(offered).toHaveText(withoutPan);
  const fault = '{PAN} is the password column. A file must not carry its own password in its name.';
  await expect(page.getByRole('alert').getByText(fault, { exact: true })).toBeVisible();

  // With another column for the passwords, the one let go is offered again and that one is not.
  await page.getByLabel('Password column').selectOption({ label: 'Date of Birth' });
  const withoutBirth = ['{name}', '{id}', '{period}', '{PAN}', '{Department}'];
  await expect(offered).toHaveText(withoutBirth);
  await lockSwitch(page).uncheck();
  await expect(offered).toHaveText(withoutBirth);
});

test('passwords need a licence, and with one each payslip opens only with its own', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  const built = await engineBuild();
  const pan = (employee: number): string => truth.rows[employee][truth.panColumn];
  await openTool(page);
  await addBoth(page);
  await findAndDecide(page);

  // The part that needs a licence is marked. Without one the switch shows what it adds, and the split stays free.
  const mark = page.getByRole('complementary').getByText('Paid plan', { exact: true });
  await expect(mark).toBeVisible();
  await lockSwitch(page).check();
  await expect(page.getByRole('heading', { name: 'A password on every payslip' })).toBeVisible();
  await expect(page.getByText('Splitting is free. A password on each payslip needs a paid plan.')).toBeVisible();
  await expect(page.getByText('12 payslips will be written without passwords: locking them needs a paid plan.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Split and download' })).toBeEnabled();

  await enterLicence(page);
  await expect(page.getByRole('heading', { name: 'A password on every payslip' })).toHaveCount(0);
  await expect(mark).toHaveCount(0);
  await expect(page.getByLabel('Password column').locator('option:checked')).toHaveText('PAN');
  await expect(page.getByText(`For ${NAMES[0]} (${IDS[0]}) the password is DX••••••••.`)).toBeVisible();
  await expect(page.getByText('12 payslips will be written, each locked with its employee’s password.')).toBeVisible();

  // The strongest setting: every file opens with its employee's PAN and with nobody else's.
  const strongest = await unpack(await split(page), testInfo, 'aes-256');
  await expect(page.getByText('It holds 12 payslips, all locked, and a summary sheet that lists them.', { exact: true })).toBeVisible();
  expect(entryNames(strongest.archive)).toEqual(['_summary.xlsx', ...built.files.map((file) => file.fileName)]);
  for (const file of built.files) {
    const path = join(strongest.dir, file.fileName);
    expect(asksForPassword(path)).toBe(true);
    expect(opensWith(path, pan((file.employee + 1) % truth.rows.length))).toBe(false);
    expect(opensWith(path, pan(file.employee))).toBe(true);
    expect(pageCount(path, pan(file.employee))).toBe(file.pages.length);
    expect(idsIn(path, pan(file.employee))).toEqual([IDS[file.employee]]);
  }
  expect(run('qpdf', [`--password=${pan(0)}`, '--show-encryption', join(strongest.dir, built.files[0].fileName)])).toContain('R = 6');
  const summary = await summaryRows(strongest.archive);
  expect(summary.slice(1).map((row) => row[4])).toEqual(built.files.map(() => 'Yes'));
  for (const row of truth.rows) expect(summary.flat().join('\n')).not.toContain(row[truth.panColumn]);

  // A date of birth as the password: written the way the visitor chooses, here day, month, year.
  await page.getByLabel('Password column').selectOption({ label: 'Date of Birth' });
  const [year, month, day] = truth.rows[0][truth.birthColumn].split('-');
  await expect(page.getByLabel('A date is written as')).toHaveValue('DDMMYYYY');
  await expect(page.getByText(`For ${NAMES[0]} (${IDS[0]}) it is ${day}••••••.`)).toBeVisible();
  await page.getByRole('radio', { name: 'Works in older apps (AES-128)' }).check();
  const dated = await unpack(await split(page), testInfo, 'aes-128');
  const firstFile = join(dated.dir, built.files[0].fileName);
  expect(opensWith(firstFile, `${day}${month}${year}`)).toBe(true);
  expect(opensWith(firstFile, truth.rows[0][truth.birthColumn])).toBe(false);
  expect(opensWith(firstFile, pan(0))).toBe(false);
  expect(run('qpdf', [`--password=${day}${month}${year}`, '--show-encryption', firstFile])).toContain('R = 4');
  expect(idsIn(firstFile, `${day}${month}${year}`)).toEqual([IDS[0]]);

  await page.getByLabel('A date is written as').selectOption('DD/MM/YYYY');
  const slashed = await unpack(await split(page), testInfo, 'slashed');
  expect(opensWith(join(slashed.dir, built.files[0].fileName), `${day}/${month}/${year}`)).toBe(true);
  expect(errors).toEqual([]);
});

test('a payslip that cannot be locked holds the split up until the visitor decides', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  const UNREADABLE = 'पासवर्ड-१२३';
  const OPEN = [2, 4, 7];
  const rows = withPans(truth.rows, { 2: '', 4: UNREADABLE, 7: '' });
  const built = await engineBuild();
  await openTool(page);
  await addBoth(page, csvList(rows, truth.headers));
  await findAndDecide(page);
  await lockSwitch(page).check();
  await enterLicence(page);

  // Two employees have no password, and one has a password that PDF readers do not all read alike.
  const splitButton = page.getByRole('button', { name: 'Split and download' });
  await expect(page.getByText('3 payslips cannot be locked as the list stands')).toBeVisible();
  await expect(page.getByText(`${NAMES[2]} (${IDS[2]}) and ${NAMES[7]} (${IDS[7]}) have no password in the list.`)).toBeVisible();
  await expect(
    page.getByText(
      `The password for ${NAMES[4]} (${IDS[4]}) has characters that some PDF readers cannot read. Use letters, digits and common symbols only.`,
    ),
  ).toBeVisible();
  await expect(page.getByText(UNREADABLE)).toHaveCount(0);
  await expect(page.getByText('2 employees have no password. See Passwords.')).toBeVisible();
  await expect(splitButton).toBeDisabled();

  await page.getByRole('checkbox', { name: 'Leave these 3 payslips unlocked' }).check();
  await expect(page.getByText('12 payslips will be written: 9 locked, 3 unlocked on purpose.')).toBeVisible();

  const { archive, dir } = await unpack(await split(page), testInfo, 'left-unlocked');
  await expect(page.getByText('It holds 12 payslips, 9 of them locked, and a summary sheet that lists them.', { exact: true })).toBeVisible();
  expect(entryNames(archive)).toEqual(['_summary.xlsx', ...built.files.map((file) => file.fileName)]);
  for (const file of built.files) {
    const path = join(dir, file.fileName);
    const password = OPEN.includes(file.employee) ? undefined : truth.rows[file.employee][truth.panColumn];
    expect(asksForPassword(path)).toBe(password !== undefined);
    expect(pageCount(path, password)).toBe(file.pages.length);
    expect(idsIn(path, password)).toEqual([IDS[file.employee]]);
  }
  // The summary is the one the engine writes for this choice: who is locked, who is not, and why.
  const chosen = await buildPayslips({
    files,
    list: { ...list, rows },
    assignment: truth.pages,
    fileName: PATTERN,
    period: PERIOD,
    protection: { passwordColumn: truth.panColumn, encryption: 'aes-256', leaveUnlocked: OPEN },
  });
  const summary = await summaryRows(archive);
  expect(summary).toEqual(await summaryRows(await openZip(chosen.zip)));
  expect(summary[1]).toEqual([NAMES[0], IDS[0], built.files[0].fileName, '2', 'Yes']);
  expect(summary[3].slice(2)).toEqual([
    built.files[2].fileName,
    '4',
    'No',
    'Not locked, as chosen: the list has no password for this employee',
  ]);
  expect(summary[5].slice(2, 5)).toEqual([built.files[4].fileName, '7', 'No']);
  expect(summary[5][5]).toMatch(/^Not locked, as chosen: the password has characters /);
  expect(summary.flat().join('\n')).not.toContain(UNREADABLE);

  // The list added again with every password in order: the split stands, and every file is locked.
  await addFile(page, page.getByRole('button', { name: 'Open another list' }), csvList(truth.rows, truth.headers));
  await expect(page.getByText('12 payslips will be written, each locked with its employee’s password.')).toBeVisible();
  await expect(page.getByText('12 payslips found for 12 employees.', { exact: true })).toBeVisible();
  await expect(page.getByText('cannot be locked as the list stands')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a whole split runs with the network switched off', async ({ page, context }, testInfo) => {
  const errors = watchForErrors(page);
  const built = await engineBuild();

  // Everything the tool needs has arrived once the page has gone quiet: the engine's worker, which
  // carries the PDF reader, is fetched when the page opens and not when the first file arrives.
  const worker = page.waitForResponse((response) => /payslip\.worker[^/]*\.js$/.test(response.url()));
  await page.goto('/payslip-splitter/', { waitUntil: 'networkidle' });
  await (await worker).finished();
  await context.setOffline(true);

  await addBoth(page);
  await page.getByRole('button', { name: 'Find payslips' }).click();
  const cover = page.getByRole('img', { name: 'Page 1 of the payroll PDF' });
  await expect(cover).toBeVisible();
  expect(await inkIn(cover)).toBeGreaterThan(50);
  await page.getByLabel('This page belongs to').selectOption({ label: LEFT_OUT });

  const { archive, dir } = await unpack(await split(page), testInfo, 'offline');
  expect(entryNames(archive)).toEqual(['_summary.xlsx', ...built.files.map((file) => file.fileName)]);
  for (const file of built.files) expect(idsIn(join(dir, file.fileName))).toEqual([IDS[file.employee]]);
  expect(errors).toEqual([]);
});

test('a file that cannot be used is turned down in plain words, and does not stand in the way of the next one', async ({ page }, testInfo) => {
  const errors = watchForErrors(page);
  const locked = testInfo.outputPath('locked.pdf');
  run('qpdf', ['--encrypt', 'open-me', 'owner', '256', '--', fixture('payroll.pdf'), locked]);
  const listStep = page.getByRole('region', { name: 'Employee list' });

  await openTool(page);

  // The list before the PDF: it is kept, and the panel says what it waits for.
  await addFile(page, chooseFile(page), fixture('employees.xlsx'));
  const kept = page.getByRole('status').filter({ hasText: 'employees.xlsx is the employee list, which comes second.' });
  await expect(kept).toContainText('It is kept for step 2. Now add the payslips');

  await addFile(page, chooseFile(page), fixture('scanned.pdf'));
  await expect(page.getByText('scanned.pdf is a scan.')).toBeVisible();
  await expect(page.getByText(/^Its pages are pictures of text/)).toBeVisible();
  await expect(listStep.getByText('This step opens once there is a payroll PDF that can be read.')).toBeVisible();

  await addMore(page, locked);
  await expect(page.getByText('locked.pdf is protected with a password.')).toBeVisible();

  await addMore(page, { name: 'cut-short.pdf', mimeType: 'application/pdf', buffer: readFileSync(fixture('payroll.pdf')).subarray(0, 9000) });
  await expect(page.getByText('cut-short.pdf is damaged and cannot be read.')).toBeVisible();

  await addMore(page, { name: 'letter.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Dear Sir or Madam') });
  await expect(page.getByText('letter.pdf is not a PDF.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Find payslips' })).toBeDisabled();

  await addMore(page, fixture('payroll.pdf'));
  await pdfRead(page);
  // The job goes on with the one that can be used. The others are still named, each until it is taken out.
  await expect(page.getByText('cut-short.pdf is damaged and cannot be read.')).toBeVisible();
  for (const left of [3, 2, 1, 0]) {
    await page.getByRole('button', { name: 'Leave it out' }).first().click();
    await expect(page.getByRole('button', { name: 'Leave it out' })).toHaveCount(left);
  }
  await expect(page.getByText('locked.pdf')).toHaveCount(0);

  // The list that came first is there. A PDF is no employee list, and neither is an old Excel file.
  await expect(listStep.getByText(`${truth.rows.length} employees read from this list.`)).toBeVisible();
  await addFile(page, page.getByRole('button', { name: 'Open another list' }), fixture('payroll.pdf'));
  await expect(listStep.getByText('payroll.pdf is a PDF.')).toBeVisible();
  await expect(listStep.getByText('The employee list is an Excel workbook or a CSV file.')).toBeVisible();
  await addFile(page, page.getByRole('button', { name: 'Open another list' }), {
    name: 'staff.xls',
    mimeType: 'application/vnd.ms-excel',
    buffer: Buffer.from('not read at all'),
  });
  await expect(listStep.getByText('staff.xls cannot be read as a list.')).toBeVisible();

  // A list without a header row: the columns are chosen by hand, and the split then works.
  await addFile(page, page.getByRole('button', { name: 'Open another list' }), {
    name: 'no-header.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(truth.rows.map((row) => row.join(',')).join('\n'), 'utf8'),
  });
  await expect(page.getByRole('switch', { name: 'The first row holds the column titles' })).not.toBeChecked();
  await expect(page.getByText('Choose the column that holds the name or the employee ID.')).toBeVisible();
  await page.getByLabel('Employee ID', { exact: true }).selectOption({ label: 'Column A' });
  await expect(page.getByText('12 employees read from this list.')).toBeVisible();
  await page.getByRole('button', { name: 'Find payslips' }).click();
  await expect(page.getByText('12 payslips found for 12 employees. 1 page needs a look.', { exact: true })).toBeVisible();
  await expect(page.getByText('For example EMP001_Nov2026.pdf')).toBeVisible();
  expect(errors).toEqual([]);
});

/** What `watchWriting` counts. */
interface Watched {
  /** The payslips that came while the page was left alone, and in how many steps the page saw them come. */
  came: number;
  steps: number;
  /** The frames the page drew in that time. */
  frames: number;
  /** The payslips that were written while the page's main thread was held. */
  meanwhile: number;
}

/**
 * Watches the page while payslips are written: first left alone, until `payslips` of them have come and two
 * frames are drawn, and then with its main thread held for three times as long as that took. All of it is
 * counted in payslips and not in seconds, because a busy machine slows the page and the writing alike.
 */
function watchWriting(bar: Locator, payslips: number): Promise<Watched> {
  return bar.evaluate(async (bar: HTMLProgressElement, payslips) => {
    const pause = (time = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, time));
    const watched = { came: 0, steps: 0, frames: 0, meanwhile: 0 };
    let watching = true;
    const draw = (): void => {
      if (!watching) return;
      watched.frames++;
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);

    const began = performance.now();
    const first = bar.value;
    while (bar.isConnected && (watched.came < payslips || watched.frames < 2)) {
      await pause();
      if (bar.value - first > watched.came) watched.steps++;
      watched.came = bar.value - first;
    }
    watching = false;

    const alone = performance.now() - began;
    const until = performance.now() + 3 * alone;
    while (performance.now() < until);
    // What the worker sent in the meantime reaches the page bit by bit. Two payslips' time is enough for that,
    // and too short for the page to have written many itself.
    await pause(alone / 8);
    watched.meanwhile = bar.value - first - watched.came;
    return watched;
  }, payslips);
}

test('three hundred payslips are found and written without freezing the page, and can be cancelled', async ({ page }, testInfo) => {
  const python = join(ROOT, '.venv/bin/python');
  test.skip(!existsSync(python), 'The payroll of 300 employees is drawn with the project’s Python');
  test.setTimeout(600_000 * patience);
  const errors = watchForErrors(page);

  const dir = testInfo.outputPath('payroll');
  run(python, [join(ROOT, 'packages/payslip/scripts/make-payroll-pdf.py'), dir, '--employees', '300', '--only', 'plain']);
  const drawn: { headers: string[]; rows: string[][] } = JSON.parse(readFileSync(join(dir, 'plain.json'), 'utf8'));
  const timings: Record<string, number> = {};
  const timed = async <Result>(what: string, work: () => Promise<Result>): Promise<Result> => {
    const started = Date.now();
    const result = await work();
    timings[what] = Date.now() - started;
    return result;
  };

  await openTool(page);
  await timed('read', async () => {
    await addFile(page, chooseFile(page), join(dir, 'plain.pdf'));
    await pdfRead(page, 120_000 * patience);
  });
  await addFile(page, chooseFile(page), csvList(drawn.rows, drawn.headers));
  await expect(page.getByText('300 employees read from this list.')).toBeVisible();
  await timed('find', async () => {
    await page.getByRole('button', { name: 'Find payslips' }).click();
    await expect(page.getByText('300 payslips found for 300 employees.', { exact: true })).toBeVisible({ timeout: 120_000 * patience });
  });

  await lockSwitch(page).check();
  await enterLicence(page);
  const splitButton = page.getByRole('button', { name: 'Split and download' });
  const progress = page.getByRole('progressbar', { name: 'Writing' });

  // Under way with the strongest setting, the page still draws its frames, and Cancel stops the work.
  let downloads = 0;
  page.on('download', () => downloads++);
  await splitButton.click();
  await expect(progress).toBeVisible();
  await expect.poll(() => progress.evaluate((bar: HTMLProgressElement) => bar.value)).toBeGreaterThan(3);
  const { came, steps, frames, meanwhile } = await watchWriting(progress, 16);
  // To a page that is frozen they come in heaps.
  expect(steps).toBeGreaterThan(came / 2);
  expect(frames).toBeGreaterThan(1);
  // The worker writes on while the page is held. A page that did the writing itself had five at most to show.
  expect(meanwhile).toBeGreaterThan(10);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(splitButton).toBeEnabled();
  await expect(progress).toHaveCount(0);
  expect(downloads).toBe(0);

  // The same worker then writes all 300, with each strength.
  for (const [strength, revision] of [
    ['Strongest (AES-256)', 'R = 6'],
    ['Works in older apps (AES-128)', 'R = 4'],
  ]) {
    await page.getByRole('radio', { name: strength }).check();
    const download = await timed(strength, async () => {
      const caught = await split(page);
      await expect(page.getByText('It holds 300 payslips, all locked, and a summary sheet that lists them.', { exact: true })).toBeVisible({ timeout: 300_000 * patience });
      return caught;
    });
    const { archive, dir: written } = await unpack(download, testInfo, strength);
    expect(archive.entries).toHaveLength(301);
    for (const employee of [0, 149, 299]) {
      const [id, name, password] = drawn.rows[employee];
      const path = join(written, `${name.replaceAll(' ', '_')}_Nov2026.pdf`);
      expect(run('qpdf', [`--password=${password}`, '--show-encryption', path])).toContain(revision);
      expect(run('pdftotext', ['-upw', password, '-layout', path, '-'])).toContain(id);
      expect(opensWith(path, drawn.rows[(employee + 1) % 300][2])).toBe(false);
    }
  }
  expect(downloads).toBe(2);
  testInfo.annotations.push({ type: 'timings in ms', description: JSON.stringify(timings) });
  console.log(`PayslipSplit, 300 employees, in ms: ${JSON.stringify(timings)}`);
  expect(errors).toEqual([]);
});
