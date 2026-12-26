import { openAsBlob } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { closeDatabase, exportTables, openDatabase, readRows } from '@odt/access';
import type { DatabaseInfo, TableInfo } from '@odt/access';
import { readSpreadsheet } from '@odt/sheets';
import { openZip } from '@odt/zip';
import type { Download, Locator, Page } from '@playwright/test';
import { accessToExcel } from '../src/content/access-to-excel';
import { cellText } from '../src/tools/access/cell-text';
import { FREE_ROWS_PER_TABLE } from '../src/tools/access/export-plan';
import { tableEntries } from '../src/tools/access/table-entries';
import { formatCount } from '../src/ui/format-count';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

/**
 * Two databases written for this project (see fixtures/access/NOTICE). The first has a table for
 * each case the screen handles: Attendance is over the free limit, "Empty table" has no rows,
 * "Remote orders" is linked, and "Every type" has a column of every kind.
 */
const SCHOOL = fileURLToPath(new URL('./fixtures/access/every-type.accdb', import.meta.url));
const MEMBERS = fileURLToPath(new URL('./fixtures/access/members-password.mdb', import.meta.url));
const MEMBERS_PASSWORD = 's3cret पासवर्ड';

/** The same file opened by the engine here in Node, which is what the screen is checked against. */
async function engine(path: string, password?: string): Promise<DatabaseInfo> {
  return openDatabase(await openAsBlob(path), password === undefined ? {} : { password });
}

function tableOf(database: DatabaseInfo, name: string): TableInfo {
  const table = database.tables.find((candidate) => candidate.name === name);
  if (table === undefined) throw new Error(`The fixture has no table named ${name}`);
  return table;
}

/** A row as the grid shows it: its number, then each cell as the screen words it. */
function shownRow(database: DatabaseInfo, table: TableInfo, index: number): string[] {
  const [cells] = readRows(database.id, table.name, index, 1);
  return [formatCount(index + 1), ...table.columns.map((column, at) => cellText(cells[at], column.type))];
}

/** What the engine's own export of `tables` holds, read back the way a download is. */
async function engineExport(database: DatabaseInfo, tables: string[], format: 'xlsx' | 'csv'): Promise<Blob> {
  return (await exportTables(database.id, { format, tables })).blob;
}

const sheetsOf = async (file: Blob, name: string) => readSpreadsheet(file, name);

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/** Loads the page and waits until the tool has taken over from the page as the server drew it. */
async function openTool(page: Page): Promise<void> {
  await page.goto('/access-to-excel/', { waitUntil: 'networkidle' });
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

/** Presses what opens the file dialog and picks `file` in it. */
async function chooseFile(page: Page, opener: Locator, file: Parameters<Page['setInputFiles']>[1]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(file);
}

const chooseButton = (page: Page): Locator => page.getByRole('button', { name: 'Choose a file' });
const tableList = (page: Page): Locator => page.getByRole('listbox', { name: 'Tables' });
const tableOption = (page: Page, name: string): Locator =>
  tableList(page).getByRole('option', { name: new RegExp(`^${name}`) });
const gridOf = (page: Page, table: string): Locator => page.getByRole('grid', { name: `Rows of ${table}` });
const exportPanel = (page: Page): Locator => page.getByRole('complementary', { name: 'Export' });

/** The text of every cell of the grid's row `index`, once the row has arrived from the worker. */
async function gridRow(grid: Locator, index: number): Promise<string[]> {
  const row = grid.locator(`[data-row="${index}"]`);
  await expect(row).not.toHaveAttribute('aria-busy', 'true');
  return row.getByRole('gridcell').allTextContents();
}

/** Drops files on `target` the way a drag from the desktop ends. */
async function dropFiles(page: Page, target: Locator, files: { name: string; bytes: Buffer }[]): Promise<void> {
  const dataTransfer = await page.evaluateHandle(
    (dropped) => {
      const transfer = new DataTransfer();
      for (const { name, base64 } of dropped) {
        transfer.items.add(new File([Uint8Array.from(atob(base64), (character) => character.charCodeAt(0))], name));
      }
      return transfer;
    },
    files.map(({ name, bytes }) => ({ name, base64: bytes.toString('base64') })),
  );
  await target.dispatchEvent('drop', { dataTransfer });
}

/** Presses a button that downloads, and hands back the file's name and contents. */
async function download(page: Page, button: Locator): Promise<{ name: string; file: Blob }> {
  const started = page.waitForEvent('download');
  await button.click();
  const saved: Download = await started;
  return { name: saved.suggestedFilename(), file: new Blob([await readFile(await saved.path())]) };
}

test('a database opens to its tables, and its rows read as the engine reads them', async ({ page }) => {
  const errors = watchForErrors(page);
  const school = await engine(SCHOOL);
  const attendance = tableOf(school, 'Attendance');
  const students = tableOf(school, 'Students');

  await openTool(page);
  await chooseFile(page, chooseButton(page), SCHOOL);

  // The bar says what was opened, and the page heading has stepped back for the workspace.
  const database = page.getByRole('region', { name: 'every-type.accdb' });
  await expect(database.getByRole('heading', { name: 'every-type.accdb' })).toBeVisible();
  await expect(database.getByText(`${school.format}, 5 tables and 1 linked table`)).toBeVisible();
  await expect(page.locator('[data-tool-hero]')).toHaveAttribute('data-state', 'working');

  // Every table the engine finds is listed with its number of rows, linked ones marked.
  await expect(tableList(page).getByRole('option')).toHaveText(
    tableEntries(school).map((entry) =>
      entry.kind === 'table' ? `${entry.name}${formatCount(entry.table.rowCount)} rows` : `${entry.name}Linked`,
    ),
  );
  // Too few tables for the filter field.
  await expect(page.getByRole('searchbox')).toHaveCount(0);

  // The tables take the height of the window, less the same margin over and under them that the side panel keeps.
  const height = await database.evaluate((element) => element.getBoundingClientRect().height);
  expect(height).toBe((page.viewportSize()?.height ?? 0) - 32);

  // The first table opens by itself.
  await expect(tableOption(page, 'Attendance')).toHaveAttribute('aria-selected', 'true');
  await expect(database.getByText('1,485 rows in 5 columns')).toBeVisible();
  const grid = gridOf(page, 'Attendance');
  await expect(grid.getByRole('columnheader')).toHaveText([
    'Row',
    ...attendance.columns.map((column) => `${column.name}\n${column.typeLabel}`),
  ]);
  for (const index of [0, 1, 9]) expect(await gridRow(grid, index)).toEqual(shownRow(school, attendance, index));

  // Rows far down are fetched when they come into view: the End key goes to the last one.
  await grid.focus();
  await page.keyboard.press('End');
  const last = attendance.rowCount - 1;
  expect(await gridRow(grid, last)).toEqual(shownRow(school, attendance, last));
  await expect(grid.locator(`[data-row="${last}"]`)).toHaveAttribute('aria-selected', 'true');
  // And a jump to the middle of the table lands on rows that are fetched in their turn.
  await grid.evaluate((element) => {
    element.scrollTop = element.scrollHeight / 2;
  });
  await expect(grid.locator(`[data-row="${last}"]`)).toHaveCount(0);
  const middle = Number(await grid.locator('[data-row]').nth(12).getAttribute('data-row'));
  expect(middle).toBeGreaterThan(500);
  expect(middle).toBeLessThan(1000);
  expect(await gridRow(grid, middle)).toEqual(shownRow(school, attendance, middle));

  // Another table: every cell of every row, empty fields blank and never the word "null".
  await tableOption(page, 'Students').click();
  await expect(database.getByText('5 rows in 9 columns')).toBeVisible();
  for (let index = 0; index < students.rowCount; index++) {
    expect(await gridRow(gridOf(page, 'Students'), index)).toEqual(shownRow(school, students, index));
  }
  expect(shownRow(school, students, 3)).toContain('');
  await expect(gridOf(page, 'Students').getByText('null')).toHaveCount(0);
  // Numbers stand against the right edge, text against the left.
  const firstRow = gridOf(page, 'Students').locator('[data-row="0"]').getByRole('gridcell');
  await expect(firstRow.nth(1)).toHaveAttribute('data-align', 'end');
  await expect(firstRow.nth(2)).not.toHaveAttribute('data-align', 'end');
  // Figures of one width come with a wide hyphen: numbers and dates have them, names do not.
  await expect(firstRow.nth(1)).toHaveCSS('font-variant-numeric', 'tabular-nums');
  await expect(firstRow.nth(2)).toHaveCSS('font-variant-numeric', 'normal');
  await expect(firstRow.nth(3)).toHaveCSS('font-variant-numeric', 'tabular-nums');

  // The arrow keys move through the list of tables.
  await tableList(page).focus();
  await page.keyboard.press('ArrowUp');
  await expect(tableOption(page, 'Remote orders')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Remote orders is a linked table' })).toBeVisible();
  await expect(page.getByText(school.linkedTables[0].source, { exact: false })).toBeVisible();
  await page.keyboard.press('Home');
  await expect(tableOption(page, 'Attendance')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('heading', { name: 'This table has no rows' })).toBeVisible();

  closeDatabase(school.id);
  expect(errors).toEqual([]);
});

test('the bar says what it knows of the file on two lines at most, in any window', async ({ page }) => {
  await openTool(page);
  await chooseFile(page, chooseButton(page), SCHOOL);
  for (const width of [1280, 1152, 1151, 1024, 992, 900, 768, 767, 700, 640]) {
    await page.setViewportSize({ width, height: 800 });
    const { height, lines, spill } = await page.getByRole('region', { name: 'every-type.accdb' }).locator('.workspace-bar').evaluate((bar) => {
      const facts = bar.querySelector('.workspace-facts');
      if (facts === null) throw new Error('The bar says nothing of the file');
      return {
        height: bar.getBoundingClientRect().height,
        lines: Math.round(facts.getBoundingClientRect().height / parseFloat(getComputedStyle(facts).lineHeight)),
        spill: bar.scrollWidth - bar.clientWidth,
      };
    });
    expect(lines, `lines in a window ${width} wide`).toBeLessThanOrEqual(2);
    // One row of controls, and at the widths too narrow for the facts beside them one line of text under it.
    expect(height, `height in a window ${width} wide`).toBeLessThanOrEqual(width < 768 || (width >= 992 && width < 1152) ? 72 : 52);
    expect(spill).toBe(0);
  }
});

// The console is left out of this one: Playwright's own stylesheet for a picture is refused by the page's policy in WebKit.
test('the ring of the focused grid lies over its header', async ({ page }) => {
  await openTool(page);
  await chooseFile(page, chooseButton(page), SCHOOL);
  const grid = gridOf(page, 'Attendance');
  await gridRow(grid, 0);
  /** A sliver of the header along its top edge. */
  const headerEdge = async () => {
    const box = await grid.boundingBox();
    if (box === null) throw new Error('The grid is not on screen');
    return page.screenshot({ clip: { x: box.x + 40, y: box.y, width: 40, height: 2 } });
  };

  // The keyboard starts in the list of tables, and the Tab key goes on to the rows.
  await expect(tableList(page)).toBeFocused();
  // The page moves as the tool takes it over; the picture waits for that to end.
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  const atRest = await headerEdge();
  await page.keyboard.press('Tab');
  await expect(grid).toBeFocused();
  expect(atRest.equals(await headerEdge())).toBe(false);
});

test('a table exports to Excel and to CSV, and the downloads hold what the engine exports', async ({ page }) => {
  const errors = watchForErrors(page);
  const school = await engine(SCHOOL);
  const students = tableOf(school, 'Students');

  await openTool(page);
  await chooseFile(page, chooseButton(page), SCHOOL);
  await tableOption(page, 'Students').click();
  const side = exportPanel(page);

  // Excel: the button names the file, the file arrives by itself, and the screen says what it holds.
  const workbook = await download(page, side.getByRole('button', { name: 'Download Students.xlsx' }));
  expect(workbook.name).toBe('Students.xlsx');
  const [sheet, ...others] = await sheetsOf(workbook.file, workbook.name);
  expect(others).toEqual([]);
  expect(sheet.name).toBe('Students');
  expect(sheet.rows[0]).toEqual(students.columns.map((column) => column.name));
  expect(sheet.rows).toHaveLength(students.rowCount + 1);
  // One row spelt out as the fixture was written, so that the check does not rest on the engine alone.
  expect(sheet.rows[1].slice(0, 3)).toEqual(['1', 'Aarav Sharma', '2011-04-17']);
  expect(sheet.rows).toEqual((await sheetsOf(await engineExport(school, ['Students'], 'xlsx'), 'Students.xlsx'))[0].rows);
  await expect(side.getByText('Students.xlsx was downloaded')).toBeVisible();
  await expect(side.getByText('It holds 5 rows.')).toBeVisible();

  // It stays available to download again.
  const again = await download(page, side.getByRole('button', { name: 'Download again' }));
  expect(again.name).toBe('Students.xlsx');
  expect(new Uint8Array(await again.file.arrayBuffer())).toEqual(new Uint8Array(await workbook.file.arrayBuffer()));

  // CSV: one file for one table, byte for byte what the engine writes.
  await side.getByRole('button', { name: 'CSV', exact: true }).click();
  await expect(side.getByText('One CSV file.')).toBeVisible();
  const csv = await download(page, side.getByRole('button', { name: 'Download Students.csv' }));
  expect(csv.name).toBe('Students.csv');
  expect(await csv.file.text()).toBe(await (await engineExport(school, ['Students'], 'csv')).text());

  // Several tables as CSV come as a ZIP with a file for each. These three are under the free limit.
  await side.getByRole('button', { name: 'Chosen tables' }).click();
  await side.getByRole('checkbox', { name: /^Every type/ }).check();
  await side.getByRole('checkbox', { name: /^Empty table/ }).check();
  await expect(side.getByText('3 of 5 ticked')).toBeVisible();
  await expect(side.getByText('A ZIP file with a CSV file for each table.')).toBeVisible();
  const zipped = await download(page, side.getByRole('button', { name: 'Download 3 tables as CSV' }));
  expect(zipped.name).toBe('every-type.zip');
  const archive = await openZip(zipped.file);
  const expected = await openZip(await engineExport(school, ['Empty table', 'Every type', 'Students'], 'csv'));
  expect(archive.entries.map((entry) => entry.name)).toEqual(['Empty table.csv', 'Every type.csv', 'Students.csv']);
  for (const { name } of archive.entries) expect(await archive.read(name), name).toEqual(await expected.read(name));

  // The same three as Excel: one workbook with a sheet for each.
  await side.getByRole('button', { name: 'Excel workbook' }).click();
  const book = await download(page, side.getByRole('button', { name: 'Download 3 tables as Excel' }));
  expect(book.name).toBe('every-type.xlsx');
  expect(await sheetsOf(book.file, book.name)).toEqual(
    await sheetsOf(await engineExport(school, ['Empty table', 'Every type', 'Students'], 'xlsx'), 'every-type.xlsx'),
  );
  // "Every type" holds a text longer than an Excel cell takes, and the screen says that it was cut.
  await expect(side.getByText(/1 cell held more text than an Excel cell takes/)).toBeVisible();

  closeDatabase(school.id);
  expect(errors).toEqual([]);
});

test('without a licence an export stops at the free limit and says so; a licence lifts it', async ({ page }) => {
  const errors = watchForErrors(page);
  const school = await engine(SCHOOL);
  const attendance = tableOf(school, 'Attendance');
  expect(attendance.rowCount).toBeGreaterThan(FREE_ROWS_PER_TABLE);
  const whole = (await sheetsOf(await engineExport(school, ['Attendance'], 'xlsx'), 'Attendance.xlsx'))[0].rows;

  await openTool(page);
  await chooseFile(page, chooseButton(page), SCHOOL);
  const side = exportPanel(page);

  // Looking is free: the table over the limit is open, and all of it can be read.
  await expect(gridOf(page, 'Attendance')).toHaveAttribute('aria-rowcount', String(attendance.rowCount + 1));

  // The export of it is where the free part ends. The panel gives the page's own words and the facts.
  await expect(side.getByRole('button', { name: /^Download Attendance/ })).toHaveCount(0);
  await expect(side.getByRole('heading', { name: 'Export every row' })).toBeVisible();
  await expect(
    side.getByText(
      `${accessToExcel.labels.unlockPrompt} Attendance has 1,485 rows. Without a plan an export stops at 1,000 rows per table.`,
    ),
  ).toBeVisible();

  // What can be had without one: the first 1,000 rows, in a file whose name says so.
  const cut = await download(page, side.getByRole('button', { name: 'Download the first 1,000 rows', exact: true }));
  expect(cut.name).toBe('Attendance (first 1,000 rows).xlsx');
  expect((await sheetsOf(cut.file, cut.name))[0].rows).toEqual(whole.slice(0, FREE_ROWS_PER_TABLE + 1));
  await expect(side.getByText('Attendance (first 1,000 rows).xlsx was downloaded')).toBeVisible();
  await expect(side.getByText('It holds the first 1,000 of 1,485 rows.')).toBeVisible();

  // All tables: the one over the limit is cut, the others are whole, and the name says so again.
  await side.getByRole('button', { name: 'All tables' }).click();
  await side.getByRole('button', { name: 'CSV', exact: true }).click();
  const all = await download(page, side.getByRole('button', { name: 'Download the first 1,000 rows of each table' }));
  expect(all.name).toBe('every-type (first 1,000 rows per table).zip');
  const archive = await openZip(all.file);
  expect(archive.entries.map((entry) => entry.name)).toEqual(school.tables.map((table) => `${table.name}.csv`));
  for (const table of school.tables) {
    const [sheet] = await sheetsOf(await archive.blob(`${table.name}.csv`), `${table.name}.csv`);
    const [full] = await sheetsOf(await engineExport(school, [table.name], 'csv'), `${table.name}.csv`);
    expect(sheet.rows, table.name).toEqual(full.rows.slice(0, FREE_ROWS_PER_TABLE + 1));
  }
  await expect(
    side.getByText('It holds the first 1,000 rows of each table: 1,014 of 1,499 rows in all.'),
  ).toBeVisible();

  // A key for another tool changes nothing here.
  await side.getByRole('button', { name: 'Enter a licence key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox').fill(await mintTestLicence(['replace']));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(side.getByRole('button', { name: 'Download the first 1,000 rows of each table' })).toBeVisible();
  await expect(side.getByText('Your lifetime licence for Batch Replace does not cover this tool.')).toBeVisible();

  // A key for this tool takes the limit away, without the database being opened again.
  await side.getByRole('button', { name: 'Enter a licence key' }).click();
  await dialog.getByRole('textbox').fill(await mintTestLicence(['all'], 'month'));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(side.getByRole('heading', { name: 'Export every row' })).toHaveCount(0);

  await side.getByRole('button', { name: 'This table' }).click();
  await side.getByRole('button', { name: 'Excel workbook' }).click();
  const unlocked = await download(page, side.getByRole('button', { name: 'Download Attendance.xlsx' }));
  expect(unlocked.name).toBe('Attendance.xlsx');
  expect((await sheetsOf(unlocked.file, unlocked.name))[0].rows).toEqual(whole);
  await expect(side.getByText('It holds 1,485 rows.')).toBeVisible();

  closeDatabase(school.id);
  expect(errors).toEqual([]);
});

test('a database with a password asks for it in place', async ({ page }) => {
  const errors = watchForErrors(page);
  const members = await engine(MEMBERS, MEMBERS_PASSWORD);
  const table = tableOf(members, 'Members');

  await openTool(page);
  await chooseFile(page, chooseButton(page), MEMBERS);

  await expect(page.getByRole('heading', { name: 'members-password.mdb has a password' })).toBeVisible();
  const field = page.getByLabel('Password');
  await expect(field).toBeFocused();

  await field.fill('not the password');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('That password does not open this database. Check it and try again.');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toBeFocused();

  await field.fill(MEMBERS_PASSWORD);
  await page.getByRole('button', { name: 'Open', exact: true }).click();
  await expect(page.getByRole('region', { name: 'members-password.mdb' }).getByText(`${members.format}, 1 table`)).toBeVisible();
  for (let index = 0; index < table.rowCount; index++) {
    expect(await gridRow(gridOf(page, 'Members'), index)).toEqual(shownRow(members, table, index));
  }

  closeDatabase(members.id);
  expect(errors).toEqual([]);
});

test('a file that is not a database is turned away in plain words, and the next one opens', async ({ page }) => {
  const errors = watchForErrors(page);
  await openTool(page);

  await chooseFile(page, chooseButton(page), {
    name: 'budget.xlsx',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('PK\u0003\u0004 not a database'),
  });
  const refusal = page.getByRole('alert');
  await expect(refusal).toContainText('budget.xlsx is not an Access database.');
  await expect(refusal).toContainText('Choose a file whose name ends in .accdb or .mdb.');
  await expect(page.locator('[data-tool-hero]')).not.toHaveAttribute('data-state', 'working');

  // A database cut off inside its first page: damaged, and said to be.
  await chooseFile(page, chooseButton(page), {
    name: 'cut short.accdb',
    mimeType: 'application/octet-stream',
    buffer: (await readFile(SCHOOL)).subarray(0, 1000),
  });
  await expect(refusal).toContainText('cut short.accdb is damaged and cannot be read.');

  // The panel still takes a file, and a whole database opens.
  await chooseFile(page, chooseButton(page), SCHOOL);
  await expect(tableOption(page, 'Attendance')).toHaveAttribute('aria-selected', 'true');
  await expect(refusal).toHaveCount(0);

  // "Open another file" replaces it, and does the same where a database waits for its password.
  await chooseFile(page, page.getByRole('button', { name: 'Open another file' }), MEMBERS);
  await expect(page.getByRole('heading', { name: 'members-password.mdb has a password' })).toBeVisible();
  await chooseFile(page, page.getByRole('button', { name: 'Open another file' }), SCHOOL);
  await expect(tableOption(page, 'Attendance')).toHaveAttribute('aria-selected', 'true');

  expect(errors).toEqual([]);
});

test('a dropped database opens, wherever it lands, and a file dropped with it is said to be left out', async ({ page }) => {
  const errors = watchForErrors(page);
  const school = { name: 'every-type.accdb', bytes: await readFile(SCHOOL) };
  const members = { name: 'members-password.mdb', bytes: await readFile(MEMBERS) };
  await openTool(page);

  // Two files on the panel: the database opens whichever comes first, and the other is accounted for.
  await dropFiles(page, page.locator('.dropzone'), [{ name: 'Read me.txt', bytes: Buffer.from('notes') }, school]);
  await expect(tableOption(page, 'Attendance')).toHaveAttribute('aria-selected', 'true');
  const note = page.getByRole('status').filter({ hasText: '1 file was left out' });
  await expect(note).toContainText('One database opens at a time.');

  // With a database open the whole page takes a drop, which opens in its place.
  await dropFiles(page, page.locator('body'), [members]);
  await expect(page.getByRole('heading', { name: 'members-password.mdb has a password' })).toBeVisible();

  expect(errors).toEqual([]);
});

test('the whole job runs with the network switched off', async ({ page, context }) => {
  const errors = watchForErrors(page);
  const school = await engine(SCHOOL);
  const members = await engine(MEMBERS, MEMBERS_PASSWORD);
  const students = tableOf(school, 'Students');

  // Nothing may even be asked for once the connection is off, whether or not the job could do without it.
  const asked: string[] = [];
  page.on('requestfailed', (request) => {
    if (!request.url().startsWith('blob:')) asked.push(request.url());
  });

  // As the site tells a visitor to check it: load the page, wait until it has finished loading,
  // which takes in the parts of the typeface it fetches once it is idle, go offline, and do the job.
  await openTool(page);
  await expect
    .poll(() => page.evaluate(() => [...document.fonts].filter((face) => face.family.includes('Inter Variable') && face.status !== 'loaded').length))
    .toBe(0);
  await context.setOffline(true);

  await chooseFile(page, chooseButton(page), SCHOOL);
  await tableOption(page, 'Students').click();
  expect(await gridRow(gridOf(page, 'Students'), 0)).toEqual(shownRow(school, students, 0));

  const side = exportPanel(page);
  const workbook = await download(page, side.getByRole('button', { name: 'Download Students.xlsx' }));
  expect((await sheetsOf(workbook.file, workbook.name))[0].rows).toEqual(
    (await sheetsOf(await engineExport(school, ['Students'], 'xlsx'), 'Students.xlsx'))[0].rows,
  );
  await side.getByRole('button', { name: 'CSV', exact: true }).click();
  const csv = await download(page, side.getByRole('button', { name: 'Download Students.csv' }));
  expect(await csv.file.text()).toBe(await (await engineExport(school, ['Students'], 'csv')).text());

  // A second database, and a third: nothing is fetched to open another file either.
  await chooseFile(page, page.getByRole('button', { name: 'Open another file' }), MEMBERS);
  await page.getByLabel('Password').fill(MEMBERS_PASSWORD);
  await page.keyboard.press('Enter');
  expect(await gridRow(gridOf(page, 'Members'), 0)).toEqual(shownRow(members, tableOf(members, 'Members'), 0));
  await chooseFile(page, page.getByRole('button', { name: 'Open another file' }), SCHOOL);
  await expect(tableOption(page, 'Attendance')).toHaveAttribute('aria-selected', 'true');
  // The format chosen for the first database is still the one in use.
  const limited = await download(
    page,
    exportPanel(page).getByRole('button', { name: 'Download the first 1,000 rows', exact: true }),
  );
  expect(limited.name).toBe('Attendance (first 1,000 rows).csv');

  closeDatabase(school.id);
  closeDatabase(members.id);
  expect(asked).toEqual([]);
  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the tables are a drop-down, the rows scroll inside their box, and nothing runs off the side', async ({ page }) => {
    const errors = watchForErrors(page);
    const school = await engine(SCHOOL);
    const students = tableOf(school, 'Students');

    await openTool(page);
    await chooseFile(page, chooseButton(page), SCHOOL);

    await expect(tableList(page)).toBeHidden();
    const pick = page.getByLabel('Table', { exact: true });
    await expect(pick).toHaveValue('Attendance');
    // The keyboard starts there, and a ring shows it, though the file was chosen with the mouse.
    await expect(pick).toBeFocused();
    await expect(page.locator('select:focus-visible')).toHaveCount(1);
    await expect(pick.locator('option')).toHaveText(
      tableEntries(school).map((entry) =>
        entry.kind === 'table'
          ? `${entry.name} (${formatCount(entry.table.rowCount)} ${entry.table.rowCount === 1 ? 'row' : 'rows'})`
          : `${entry.name} (linked)`,
      ),
    );
    await pick.selectOption('Students');
    expect(await gridRow(gridOf(page, 'Students'), 0)).toEqual(shownRow(school, students, 0));

    // Five rows take the room of five rows, with nothing blank under them.
    const spare = await gridOf(page, 'Students').evaluate((element) => {
      const last = element.querySelector('[data-row="4"]')?.getBoundingClientRect().bottom ?? Number.NaN;
      return Math.abs(Math.round(element.getBoundingClientRect().top + element.clientHeight - last));
    });
    expect(spare).toBe(0);

    // Nine columns do not fit: they scroll inside the grid, not the page.
    const sideways = await gridOf(page, 'Students').evaluate((element) => element.scrollWidth > element.clientWidth);
    expect(sideways).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    const workbook = await download(page, exportPanel(page).getByRole('button', { name: 'Download Students.xlsx' }));
    expect(workbook.name).toBe('Students.xlsx');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);

    closeDatabase(school.id);
    expect(errors).toEqual([]);
  });

  test('what a free export downloaded is said in view, on the smallest phone too', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await openTool(page);
    await chooseFile(page, chooseButton(page), SCHOOL);
    const side = exportPanel(page);
    await download(page, side.getByRole('button', { name: 'Download the first 1,000 rows', exact: true }));
    await expect(side.locator('.side-outcome .notice')).toBeInViewport({ ratio: 1 });
    // The focus goes to what took the pressed button's place, and the page does not follow it.
    await expect(side.getByRole('group', { name: 'Export every row' }).locator(':focus')).toHaveCount(1);
    await expect(side.locator('.side-outcome .notice')).toBeInViewport({ ratio: 1 });
  });
});
