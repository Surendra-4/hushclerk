import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Locator, Page } from '@playwright/test';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { mintTestLicence } from './licence';
import { patience } from './patience';
import { expect } from './test';

/** What the browser tests of PayslipSplit with several PDFs have in common: the files, and the ways to add them. */

/** A file as the browser tests hand it over. */
export interface Upload {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

export const pdf = (name: string, buffer: Buffer): Upload => ({ name, mimeType: 'application/pdf', buffer });

const engineFixture = (name: string): Buffer =>
  readFileSync(fileURLToPath(new URL(`../../../packages/payslip/tests/fixtures/${name}`, import.meta.url)));

/**
 * The payslips that TallyPrime's Export wrote, one for each employee, for an invented company: see
 * packages/payslip/tests/tally-files.test.ts.
 */
export const RAMESH = pdf('Ramesh Kumar.pdf', engineFixture('from-tally.pdf'));
export const [LAKSHMI, NARAYANAN, PRIYA, IYER] = ['Lakshmi', 'Lakshmi Narayanan', 'Priya Nair-Menon', 'S. K. Iyer'].map((name) =>
  pdf(`${name}.pdf`, engineFixture(`tally/${name}.pdf`)),
);
/** One PDF with the payslips of Maria D'Souza, Ramesh Kumar, Ramesh Kumar Singh and Venkata ... Rao, in this order. */
export const FOUR = engineFixture('from-tally-joined.pdf');

/** The five that have a file of their own. */
export const PEOPLE = [
  ['EMP001', 'Ramesh Kumar', 'RK-pan-1'],
  ['EMP003', 'Lakshmi', 'LL-pan-3'],
  ['EMP004', 'Lakshmi Narayanan', 'LN-pan-4'],
  ['EMP006', 'Priya Nair-Menon', 'PN-pan-6'],
  ['EMP007', 'S. K. Iyer', 'SI-pan-7'],
];

export const listOf = (people: readonly string[][], headers = ['Emp Code', 'Employee Name', 'PAN'], name = 'employees.csv'): Upload => ({
  name,
  mimeType: 'text/csv',
  buffer: Buffer.from([headers, ...people].map((row) => row.join(',')).join('\r\n'), 'utf8'),
});

/** The people of a made-up payroll, as many as are wanted. */
export const staffOf = (count: number): string[][] =>
  Array.from({ length: count }, (_, index) => [`STF${1001 + index}`, `Worker ${String(index + 1).padStart(4, '0')}`, `pan-${1001 + index}`]);

/** A PDF with these lines of text, page by page. */
export async function pdfOf(pages: readonly (readonly string[])[]): Promise<Buffer> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = document.addPage([595, 842]);
    lines.forEach((line, index) => page.drawText(line, { x: 50, y: 780 - index * 18, size: 11, font }));
  }
  return Buffer.from(await document.save());
}

/** The lines of somebody's payslip, with more under them if any are given. */
export const payslipOf = ([id, name]: readonly string[], period = 'October 2026', more: readonly string[] = []): string[] => [
  'Acme Mills Private Limited', `Payslip for ${period}`, `Employee number: ${id}`, `Employee name: ${name}`, 'Net pay 38,400.00', ...more,
];

/** A payslip for each, one to a page. A few hundred take the tool seconds to read and to write. */
export const payrollOf = (people: readonly string[][], period?: string, more?: readonly string[]): Promise<Buffer> =>
  pdfOf(people.map((person) => payslipOf(person, period, more)));

/** A letter to somebody, which is no payslip. */
export const letterTo = (name: string): Promise<Buffer> =>
  pdfOf([['Acme Mills Private Limited', 'Notice', `Dear ${name},`, 'The office will remain closed on Friday.', 'Payroll department']]);

/** Opens the tool and waits until its screen answers: a press that comes before that is lost. */
export async function openTool(page: Page): Promise<void> {
  await page.goto('/payslip-splitter/');
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

/** Presses what opens the file dialog and picks files in it, or a folder. */
export async function choose(page: Page, opener: Locator, files: Upload | Upload[] | string | string[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(files);
}

/** The button of the panel the tool opens with. */
export const chooseFiles = (page: Page): Locator => page.getByRole('button', { name: 'Choose files' });

export async function addMore(page: Page, files: Upload | Upload[] | string | string[]): Promise<void> {
  const item = page.getByRole('menuitem', { name: 'Files' });
  // The menu closes when the page scrolls under it, as it does while the workspace comes in. It is then opened again.
  await expect(async () => {
    if (!(await item.isVisible())) await page.getByRole('button', { name: 'Add more' }).click();
    const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
    chooser.catch(() => {});
    await item.click({ timeout: 2000 });
    await (await chooser).setFiles(files);
  }).toPass();
}

/** Adds a folder to a job by the menu of the first step, which is opened again as for files. */
export async function addFolder(page: Page, folder: string): Promise<void> {
  const item = page.getByRole('menuitem', { name: 'A folder' });
  await expect(async () => {
    if (!(await item.isVisible())) await page.getByRole('button', { name: 'Add more' }).click();
    const chooser = page.waitForEvent('filechooser', { timeout: 5000 });
    chooser.catch(() => {});
    await item.click({ timeout: 2000 });
    await (await chooser).setFiles(folder);
  }).toPass();
}

export const step = (page: Page, name: string): Locator => page.getByRole('region', { name });
export const pdfStep = (page: Page): Locator => step(page, 'Payroll PDFs');
/** The bar in the first step that shows how far the PDFs have been read. */
export const readingBar = (page: Page): Locator => pdfStep(page).getByRole('progressbar');
/** Waits until every PDF has been read. The words beside the bar count pages too, so none of them says that. */
export async function allRead(page: Page): Promise<void> {
  await expect(pdfStep(page)).toBeVisible();
  await expect(readingBar(page)).toHaveCount(0, { timeout: 120_000 * patience });
}

export const filesInJob = (page: Page): Locator => page.getByRole('list', { name: 'The PDFs of this job' }).getByRole('listitem');
export const grid = (page: Page): Locator => page.getByRole('grid', { name: 'Who gets which pages' });
/** What the table says, row by row, without its heading. */
export async function shownRows(page: Page): Promise<string[][]> {
  const rows = await grid(page).getByRole('row').evaluateAll((drawn) =>
    drawn.map((row) => Array.from(row.querySelectorAll('[role=gridcell]'), (cell) => cell.textContent?.trim() ?? '')),
  );
  return rows.slice(1);
}

/** Turns the locking on, with a licence for it. */
export async function lockWithLicence(page: Page): Promise<void> {
  await page.getByRole('switch', { name: 'Lock each payslip with the employee’s own password' }).check();
  await page.getByRole('button', { name: 'Enter a licence key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox', { name: 'Licence key' }).fill(await mintTestLicence(['all'], 'month'));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
}
