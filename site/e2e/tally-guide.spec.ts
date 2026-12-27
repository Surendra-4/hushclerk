import { readFileSync } from 'node:fs';
import { tallyPayslipPassword as guide } from '../src/content/tally-payslip-password';
import { expect, test } from './helpers/test';

/**
 * The guide for TallyPrime sends its reader to controls of PayslipSplit by their labels. Here its steps are
 * followed with files that TallyPrime wrote, and the labels are read out of the guide's own words: so a
 * control that is renamed, or is no longer there when the guide names it, fails this test.
 */
const quotedIn = (words: unknown): string[] => [...JSON.stringify(words).matchAll(/“([^”]+)”/g)].map(([, label = '']) => label);

/** The people whose payslips are in packages/payslip/tests/fixtures/tally, each in a file named after them. */
const PEOPLE = [
  ['Lakshmi', 'EMP003', 'Kite4821'],
  ['Lakshmi Narayanan', 'EMP004', 'Tent7305'],
  ['Priya Nair-Menon', 'EMP006', 'Lamp2964'],
  ['S. K. Iyer', 'EMP007', 'Boat5178'],
] as const;
const payslips = PEOPLE.map(([name]) => ({
  name: `${name}.pdf`,
  mimeType: 'application/pdf',
  buffer: readFileSync(new URL(`../../packages/payslip/tests/fixtures/tally/${name}.pdf`, import.meta.url)),
}));

test('the labels that the guide for TallyPrime quotes are controls of PayslipSplit, each where the guide names it', async ({ page }) => {
  const [, , adding, locking] = guide.steps;
  const [chooseFiles = '', chooseFolder = ''] = quotedIn(adding);
  const [find = '', lock = '', split = ''] = quotedIn(locking);
  // A label that is quoted anywhere else would need a place in this test.
  expect(quotedIn(guide)).toEqual([chooseFiles, chooseFolder, find, lock, split]);

  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await page.goto('/payslip-splitter/');
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);

  // "Add the PDFs and your list."
  await expect(button(chooseFolder)).toBeVisible();
  const chooser = page.waitForEvent('filechooser');
  await button(chooseFiles).click();
  await (await chooser).setFiles(payslips);
  await expect(button(find)).toBeDisabled();

  // The list has the headings of the guide's own example.
  const [headings = []] = guide.questions.flatMap(({ example }) => (example === undefined ? [] : [example.columns]));
  const list = [headings, ...PEOPLE].map((row) => row.join(',')).join('\r\n');
  const dropped = await page.evaluateHandle((text) => {
    const data = new DataTransfer();
    data.items.add(new File([text], 'employees.csv', { type: 'text/csv' }));
    return data;
  }, list);
  await page.dispatchEvent('body', 'drop', { dataTransfer: dropped });

  // "Check, lock and download."
  await button(find).click();
  // A row for each of them, under the heads.
  await expect(page.getByRole('grid').getByRole('row')).toHaveCount(PEOPLE.length + 1);
  const lockEach = page.getByRole('switch', { name: lock, exact: true });
  await expect(lockEach).not.toBeChecked();
  await lockEach.check();
  await expect(button(split)).toBeEnabled();
});
