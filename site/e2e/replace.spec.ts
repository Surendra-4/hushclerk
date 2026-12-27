import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultOptions, scan } from '@odt/replace';
import type { FileReport, Match, Rule } from '@odt/replace';
import { readSpreadsheet } from '@odt/sheets';
import { createZip, openZip } from '@odt/zip';
import type { ZipArchive } from '@odt/zip';
import type { Download, FileChooser, Locator, Page } from '@playwright/test';
import { batchReplace } from '../src/content/batch-replace';
import { buyLabel, freeFileLimit, offers } from '../src/content/pricing';
import { inNewTab, seePlans } from '../src/content/shared';
import { foundSentence, replacedSentence } from '../src/tools/replace/words';
import { plansNotOnSale } from '../src/ui/licence-words';
import { drop } from './helpers/drop';
import { holdEffects } from './helpers/hold-effects';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';

/** A folder as a visitor would add it: Finance, Letters and Presentations inside "Company files". */
const FOLDER = fileURLToPath(new URL('./fixtures/replace/Company files', import.meta.url));

/** The folder's files, by the paths the tool lists them under, in the order it lists them. */
const FOLDER_FILES = [
  'Company files/Finance/Customers.xlsx',
  'Company files/Finance/Price list.xlsx',
  'Company files/Finance/Suppliers.xlsx',
  'Company files/Letters/Minutes.docx',
  'Company files/Letters/Offer letter.docx',
  'Company files/Letters/Supply agreement.docx',
  'Company files/Presentations/Annual review.pptx',
  'Company files/Presentations/Offices.pptx',
];

const fixture = (path: string): string => join(FOLDER, '..', path);

function rule(find: string, replace: string): Rule {
  return { find, replace, matchCase: false, wholeWord: false, regex: false };
}

const ACME = rule('Acme Pvt Ltd', 'Nova Technologies');
const GLOBEX = rule('Globex Corporation', 'Initech Corporation');
/** A phrase none of the files holds, as a typing mistake would be. */
const TYPO = rule('Acme Pty Ltd', 'Nova Technologies');

/** How an old Word file and a password-protected one both begin: the engine tells them apart by name. */
const COMPOUND_FILE = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(504)]);

/** A Word file of one paragraph, as small as a Word file gets. */
async function wordFile(paragraph: string): Promise<Buffer> {
  const part = (name: string, xml: string) => ({ name, data: new TextEncoder().encode(xml) });
  const file = await createZip([
    part(
      '[Content_Types].xml',
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '</Types>',
    ),
    part(
      '_rels/.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '</Relationships>',
    ),
    part(
      'word/document.xml',
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
        `<w:body><w:p><w:r><w:t>${paragraph}</w:t></w:r></w:p></w:body></w:document>`,
    ),
  ]);
  return Buffer.from(await file.arrayBuffer());
}

/** What the engine itself, run here in Node, finds in a file. */
function scanned(file: Blob, name: string, rules: readonly Rule[]): Promise<FileReport> {
  return scan(file, name, rules, defaultOptions);
}

function scannedFixtures(paths: readonly string[], rules: readonly Rule[]): Promise<FileReport[]> {
  return Promise.all(
    paths.map(async (path) => scanned(new Blob([await readFile(fixture(path))]), basename(path), rules)),
  );
}

/** A match as a line of changes.csv. */
const changeLine = (path: string, match: Match): string[] => [path, match.where.label, match.found, match.replacement];

async function openDownload(download: Download): Promise<ZipArchive> {
  expect(download.suggestedFilename()).toBe('updated-files.zip');
  return openZip(new Blob([await readFile(await download.path())]));
}

/** The lines of one of the archive's reports, without its header. */
async function reportLines(archive: ZipArchive, name: string, header: string[]): Promise<string[][]> {
  const [sheet] = await readSpreadsheet(await archive.blob(name), name);
  expect(sheet.rows[0]).toEqual(header);
  return sheet.rows.slice(1);
}

const entryNames = (archive: ZipArchive): string[] => archive.entries.map((entry) => entry.name);

/**
 * Opens the menu behind "Add more", once the page has changed over to the workspace. Before that the
 * page still moves, the menu closes when the page scrolls, as it is meant to, and a click on what was
 * in it is then tried for ever.
 */
async function openAddMore(page: Page): Promise<void> {
  const more = page.getByRole('button', { name: 'Add more' });
  // First the workspace has to be there: before it is, nothing moves yet either.
  await expect(more).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.getAnimations().length)).toBe(0);
  await more.click();
}

/** Presses what opens the file dialog and picks `files` in it: paths, a folder's path, or files made up here. */
async function addFiles(page: Page, opener: Locator, files: Parameters<FileChooser['setFiles']>[0]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(files);
}

async function typeRule(page: Page, index: number, { find, replace }: Rule): Promise<void> {
  await page.getByLabel('Find', { exact: true }).nth(index).fill(find);
  await page.getByLabel('Replace with', { exact: true }).nth(index).fill(replace);
}

/**
 * Pastes text into a field from the clipboard, with the keys a visitor presses. A paste event made
 * by a script will not do: in Firefox it arrives with an empty clipboard, whatever it was given.
 */
async function paste(field: Locator, text: string): Promise<void> {
  await field.evaluate((element, copied) => {
    const fill = (event: ClipboardEvent): void => {
      event.preventDefault();
      event.clipboardData?.setData('text/plain', copied);
    };
    element.ownerDocument.addEventListener('copy', fill, { once: true });
  }, text);
  await field.press('ControlOrMeta+C');
  await field.press('ControlOrMeta+V');
}

async function preview(page: Page, sentence: string): Promise<void> {
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(page.getByText(sentence, { exact: true })).toBeVisible();
}

/** Whether the pricing page has anything to buy for this visitor, which depends on the addresses the build was given. */
async function sellsPlans(page: Page): Promise<boolean> {
  await page.goto('/pricing/');
  const links = offers.map((offer) => page.getByRole('link', { name: buyLabel(offer) }));
  return (await Promise.all(links.map((link) => link.count()))).some((count) => count > 0);
}

/** The folder that stands in for the one a visitor would pick in the browser's folder dialog. */
const SAVE_FOLDER = 'Updated files';

/**
 * A test cannot press buttons in the browser's own folder dialog. So where the browser has one, it
 * is answered ahead of time with a folder in the page's private file system, which is written to in
 * the same way. Firefox and Safari have none, and are left without, as their visitors are.
 */
async function pickFolderWithoutDialog(page: Page): Promise<void> {
  await page.addInitScript((folder) => {
    if (!('showDirectoryPicker' in window)) return;
    Object.defineProperty(window, 'showDirectoryPicker', {
      value: async () => (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true }),
    });
  }, SAVE_FOLDER);
}

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

test('a job goes from files to a checked download', async ({ page }) => {
  const errors = watchForErrors(page);
  await pickFolderWithoutDialog(page);
  const paths = ['Annual review.pptx', 'Customers.xlsx', 'Offer letter.docx'];
  const sources = [
    'Company files/Presentations/Annual review.pptx',
    'Company files/Finance/Customers.xlsx',
    'Company files/Letters/Offer letter.docx',
  ];
  const rules = [ACME, GLOBEX, TYPO];
  const reports = await scannedFixtures(sources, rules);
  const matchCount = reports.reduce((sum, report) => sum + report.matches.length, 0);
  expect(matchCount).toBeGreaterThan(20);

  await page.goto('/batch-replace/');
  await addFiles(page, page.getByRole('button', { name: 'Choose files' }), sources.map(fixture));
  await expect(page.getByRole('heading', { name: '3 files' })).toBeVisible();

  // What is not a current Office file is listed with the reason it is left out.
  await openAddMore(page);
  await addFiles(page, page.getByRole('menuitem', { name: 'Files' }), [
    { name: 'Read me.txt', mimeType: 'text/plain', buffer: Buffer.from('Acme Pvt Ltd') },
    { name: 'Old price list.doc', mimeType: 'application/msword', buffer: COMPOUND_FILE },
  ]);
  await expect(page.getByRole('heading', { name: '5 files' })).toBeVisible();
  const toCheck = page.getByRole('region', { name: 'Things to check' });
  await expect(toCheck.getByText('This is not a Word, PowerPoint or Excel file, so it is left out.')).toBeVisible();
  await expect(toCheck.getByText(/in the \.doc format, which cannot be changed here/)).toBeVisible();

  // No usable rule yet: the preview says what it is waiting for.
  await expect(page.getByRole('button', { name: 'Preview changes' })).toBeDisabled();
  await typeRule(page, 0, ACME);
  // Two columns copied from a spreadsheet become two rules in one paste.
  await paste(
    page.getByLabel('Find', { exact: true }).nth(1),
    `${GLOBEX.find}\t${GLOBEX.replace}\r\n${TYPO.find}\t${TYPO.replace}\r\n`,
  );
  await expect(page.getByLabel('Find', { exact: true })).toHaveCount(4);
  await expect(page.getByLabel('Find', { exact: true }).nth(2)).toHaveValue(TYPO.find);
  await expect(page.getByLabel('Replace with', { exact: true }).nth(1)).toHaveValue(GLOBEX.replace);

  // The counts on screen are the engine's own.
  const withMatches = reports.filter((report) => report.matches.length > 0).length;
  await preview(page, foundSentence(matchCount, withMatches, 5));
  for (const [index, { find }] of rules.entries()) {
    const count = reports.flatMap((report) => report.matches).filter((match) => match.rule === index).length;
    if (count > 0) await expect(page.getByRole('button', { name: `${find} ${count}`, exact: true })).toBeVisible();
    else await expect(page.getByText(`No matches: ${find}`, { exact: true })).toBeVisible();
  }
  await expect(page.getByText(`${reports[0].matches.length} matches`, { exact: true }).first()).toBeVisible();

  // One match is switched off: the first one of the first file.
  const [kept] = reports[0].matches;
  const firstMatch = page.getByRole('checkbox', { name: /^Replace “/ }).first();
  await expect(firstMatch).toHaveAccessibleName(`Replace “${kept.found}” in ${kept.where.label}`);
  await firstMatch.uncheck();
  await expect(page.getByText('1 match switched off')).toBeVisible();

  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Replace and download' }).click();
  const archive = await openDownload(await downloading);
  await expect(page.getByRole('status').filter({ hasText: replacedSentence(matchCount - 1, 3) }).first()).toBeVisible();
  // The button that was pressed gave way to the progress of the job, and has the focus again when it is back.
  await expect(page.getByRole('button', { name: 'Replace and download' })).toBeFocused();

  // The archive holds the three changed files and the two reports.
  expect(entryNames(archive)).toEqual([...paths, 'changes.csv', 'not-changed.csv']);

  // Scanned again, the changed files no longer hold the phrases, except for the match that was switched off.
  for (const [index, path] of paths.entries()) {
    const after = await scanned(await archive.blob(path), path, rules);
    const left = index === 0 ? [kept] : [];
    expect(after.matches.map(({ found, where }) => [found, where.label])).toEqual(
      left.map(({ found, where }) => [found, where.label]),
    );
  }

  // changes.csv lists every change that was made, and not-changed.csv what was left and why.
  const written = paths.flatMap((path, index) =>
    reports[index].matches.filter((match) => match !== kept).map((match) => changeLine(path, match)),
  );
  expect(await reportLines(archive, 'changes.csv', ['File', 'Where', 'Found', 'Replaced with'])).toEqual(written);
  const notChanged = await reportLines(archive, 'not-changed.csv', ['File', 'Reason']);
  expect(notChanged).toContainEqual([
    paths[0],
    `“${kept.found}” in ${kept.where.label} was left unchanged: it was switched off in the preview.`,
  ]);
  expect(notChanged).toContainEqual(['Read me.txt', 'This is not a Word, PowerPoint or Excel file, so it is left out.']);
  expect(notChanged.filter(([file]) => file === 'Old price list.doc')).toHaveLength(1);
  for (const { message } of reports[1].issues) expect(notChanged).toContainEqual([paths[1], message]);

  // "Download again" hands over the same archive.
  const again = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download again' }).click();
  expect(entryNames(await openDownload(await again))).toEqual(entryNames(archive));

  // The switch for the unchanged files packs the ZIP anew, with nothing replaced again, and keeps the focus.
  const downloadAgain = page.getByRole('button', { name: 'Download again' });
  const whole = page.getByRole('switch', { name: /^Include the unchanged files too/ });
  await whole.focus();
  await page.keyboard.press('Space');
  await expect(whole).toBeChecked();
  await expect(downloadAgain).toBeEnabled();
  await expect(whole).toBeFocused();
  const repacked = page.waitForEvent('download');
  await downloadAgain.click();
  expect(entryNames(await openDownload(await repacked))).toEqual(expect.arrayContaining([...paths, 'Read me.txt']));
  await whole.uncheck();
  await expect(downloadAgain).toBeEnabled();

  // "Save to a folder" writes the same files, one by one, into the folder the visitor picks. A
  // browser that cannot let them pick one is not offered the button.
  const saveToFolder = page.getByRole('button', { name: 'Save to a folder' });
  if (await page.evaluate(() => 'showDirectoryPicker' in window)) {
    await saveToFolder.click();
    await expect(page.getByText(`Saved ${archive.entries.length} files to the folder “${SAVE_FOLDER}”.`)).toBeVisible();
    const savedSizes = await page.evaluate(
      async ({ folder, names }) => {
        const root = await navigator.storage.getDirectory();
        const saved = await root.getDirectoryHandle(folder);
        return Promise.all(names.map(async (name) => (await (await saved.getFileHandle(name)).getFile()).size));
      },
      { folder: SAVE_FOLDER, names: entryNames(archive) },
    );
    expect(savedSizes).toEqual(archive.entries.map((entry) => entry.size));
  } else {
    await expect(saveToFolder).toHaveCount(0);
  }

  // Editing a rule afterwards puts the preview out of date: nothing unseen can be applied.
  await page.getByLabel('Replace with', { exact: true }).first().fill('Nova Tech');
  await expect(page.getByText(/These matches are from before you edited/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview again' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Replace and download' })).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('more files than the free limit need a licence, and the first ones go through without', async ({ page }) => {
  const errors = watchForErrors(page);
  const rules = [ACME, GLOBEX];
  const reports = await scannedFixtures(FOLDER_FILES, rules);
  const changing = FOLDER_FILES.filter((_, index) => reports[index].matches.length > 0);
  expect(changing.length).toBeGreaterThan(freeFileLimit);
  const selling = await sellsPlans(page);

  await page.goto('/batch-replace/');
  await addFiles(page, page.getByRole('button', { name: 'Choose a folder' }), FOLDER);
  await expect(page.getByRole('heading', { name: `${FOLDER_FILES.length} files` })).toBeVisible();
  await typeRule(page, 0, ACME);
  await typeRule(page, 1, GLOBEX);
  const matchCount = reports.reduce((sum, report) => sum + report.matches.length, 0);
  await preview(page, foundSentence(matchCount, changing.length, FOLDER_FILES.length));

  // Previewing was free. Replacing this many files is not, and the panel says how many there are.
  await page.getByRole('button', { name: 'Replace and download' }).click();
  const panel = page
    .getByRole('complementary', { name: 'Changes and options' })
    .getByRole('group', { name: `This job changes ${changing.length} files` });
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAccessibleDescription(batchReplace.labels.unlockPrompt);
  // The focus goes from the button that has gone to what leads the panel: the way to the plans, or
  // the part that is free while there is no plan to buy. The group's name says why it is there.
  const plans = panel.getByRole('link', { name: `${seePlans} ${inNewTab}`, exact: true });
  const free = panel.getByRole('button', { name: `Download the first ${freeFileLimit} files` });
  await expect(selling ? plans : free).toBeFocused();
  await expect(plans).toHaveAttribute('target', '_blank');
  await expect(plans).toHaveAttribute('rel', 'noopener');
  await expect(panel.getByText(plansNotOnSale).filter({ visible: true })).toHaveCount(selling ? 0 : 1);

  const downloading = page.waitForEvent('download');
  await free.click();
  const archive = await openDownload(await downloading);
  const first = changing.slice(0, freeFileLimit);
  expect(entryNames(archive)).toEqual([...first, 'changes.csv', 'not-changed.csv']);

  // The report covers those files only, and says of each other file why it was left.
  const written = first.flatMap((path) =>
    reports[FOLDER_FILES.indexOf(path)].matches.map((match) => changeLine(path, match)),
  );
  expect(await reportLines(archive, 'changes.csv', ['File', 'Where', 'Found', 'Replaced with'])).toEqual(written);
  const notChanged = await reportLines(archive, 'not-changed.csv', ['File', 'Reason']);
  for (const path of changing.slice(freeFileLimit)) {
    expect(notChanged).toContainEqual([
      path,
      `This file has matches but was not changed: without a paid plan a job changes up to ${freeFileLimit} files.`,
    ]);
  }
  await expect(
    page.getByRole('heading', { name: `${changing.length - freeFileLimit} more files have matches` }),
  ).toBeVisible();

  // With a licence key the same preview goes through whole.
  await page.getByRole('button', { name: 'Enter a licence key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox', { name: 'Licence key' }).fill(await mintTestLicence(['all'], 'month'));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('heading', { name: /more files have matches/ })).toHaveCount(0);

  const downloadingAll = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Replace and download' }).click();
  const whole = await openDownload(await downloadingAll);
  expect(entryNames(whole)).toEqual([...changing, 'changes.csv', 'not-changed.csv']);
  const allWritten = changing.flatMap((path) =>
    reports[FOLDER_FILES.indexOf(path)].matches.map((match) => changeLine(path, match)),
  );
  expect(await reportLines(whole, 'changes.csv', ['File', 'Where', 'Found', 'Replaced with'])).toEqual(allWritten);
  expect((await reportLines(whole, 'not-changed.csv', ['File', 'Reason'])).join('\n')).not.toContain('paid plan');
  for (const path of changing) {
    expect((await scanned(await whole.blob(path), basename(path), rules)).matches).toEqual([]);
  }
  await expect(
    page.getByRole('status').filter({ hasText: replacedSentence(matchCount, changing.length) }).first(),
  ).toBeVisible();

  expect(errors).toEqual([]);
});

test('a check that runs away is cancelled, and the tool carries on', async ({ page }) => {
  const errors = watchForErrors(page);
  const reports = await scannedFixtures(FOLDER_FILES, [ACME]);
  const matchCount = reports.reduce((sum, report) => sum + report.matches.length, 0);
  const withMatches = reports.filter((report) => report.matches.length > 0).length;

  await page.goto('/batch-replace/');
  await addFiles(page, page.getByRole('button', { name: 'Choose a folder' }), FOLDER);
  // A pattern with a quantifier inside a quantifier never finishes on this one line of text.
  await openAddMore(page);
  await addFiles(page, page.getByRole('menuitem', { name: 'Files' }), {
    name: 'Scream.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    buffer: await wordFile(`${'a'.repeat(40)}!`),
  });
  const total = FOLDER_FILES.length + 1;
  await expect(page.getByRole('heading', { name: `${total} files` })).toBeVisible();

  await typeRule(page, 0, rule('(a+)+b', 'x'));
  const asPattern = page.getByRole('listitem', { name: 'Change 1' }).getByRole('button', { name: 'Pattern' });
  await asPattern.click();
  await expect(asPattern).toHaveAttribute('aria-pressed', 'true');

  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(page.getByText(`${total - 1} of ${total} files`)).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('1 file has not been checked')).toBeVisible();

  // A pattern that cannot be read is flagged where it is typed, and holds the preview back.
  const find = page.getByLabel('Find', { exact: true }).first();
  await find.fill('Acme (Pvt');
  await expect(page.getByText('“Acme (Pvt” is not a valid regular expression.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview again' })).toBeDisabled();

  // With a plain phrase in its place, every file is checked: no worker is still caught in the pattern.
  await find.fill(ACME.find);
  await page.getByLabel('Replace with', { exact: true }).first().fill(ACME.replace);
  await asPattern.click();
  await expect(asPattern).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Preview again' }).click();
  await expect(page.getByText(foundSentence(matchCount, withMatches, total), { exact: true })).toBeVisible();

  expect(errors).toEqual([]);
});

test('a file that arrives as the panel is drawn is looked into like any other', async ({ page }) => {
  const letEffectsRun = await holdEffects(page);
  await page.goto('/batch-replace/');
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
  await drop(page, [
    { name: 'Offer letter.docx', mimeType: '', buffer: await readFile(fixture('Company files/Letters/Offer letter.docx')) },
    { name: 'Minutes.dat', mimeType: '', buffer: await readFile(fixture('Company files/Letters/Minutes.docx')) },
  ]);
  // Once the panel has taken the drop, which opens the workspace.
  await expect(page.locator('.workspace')).toBeVisible();
  await letEffectsRun();

  await expect(page.getByRole('heading', { name: '2 files' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Things to check' })).toContainText(
    'Inside, this is a Word file, but its name does not end in .docx; rename it and add it again.',
  );
});

test('changes and options are remembered between visits, files are not', async ({ page }) => {
  const errors = watchForErrors(page);
  const source = 'Company files/Letters/Offer letter.docx';
  const file = new Blob([await readFile(fixture(source))]);
  const wholeWords = [{ ...ACME, wholeWord: true }];
  const everywhere = await scan(file, 'Offer letter.docx', wholeWords, defaultOptions);
  const withoutNotes = await scan(file, 'Offer letter.docx', wholeWords, { ...defaultOptions, notesAndComments: false });
  expect(withoutNotes.matches.length).toBeLessThan(everywhere.matches.length);

  await page.goto('/batch-replace/');
  await addFiles(page, page.getByRole('button', { name: 'Choose files' }), fixture(source));
  await typeRule(page, 0, ACME);
  await page.getByRole('button', { name: 'Whole word' }).first().click();

  // An option changes what the engine looks at.
  await page.getByText('Options', { exact: true }).click();
  const notes = page.getByRole('switch', { name: /^Include footnotes, comments and speaker notes/ });
  await expect(notes).toBeChecked();
  await notes.uncheck();
  await preview(page, foundSentence(withoutNotes.matches.length, 1, 1));

  // The list works from the keyboard: the arrow keys walk its rows, and Space switches a match.
  await page.getByRole('grid', { name: 'Matches, file by file' }).focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Space');
  await expect(page.getByText('1 match switched off')).toBeVisible();
  await expect(page.getByRole('checkbox', { name: /^Replace “/ }).first()).not.toBeChecked();
  await page.keyboard.press('Space');
  await expect(page.getByText('1 match switched off')).toHaveCount(0);

  // A file dropped anywhere on the page is added, and one the tool does not take is counted apart.
  const dropped = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(new File(['minutes of a meeting'], 'Minutes.txt', { type: 'text/plain' }));
    return data;
  });
  await page.dispatchEvent('body', 'drop', { dataTransfer: dropped });
  await expect(page.getByRole('heading', { name: '2 files' })).toBeVisible();
  await expect(page.getByText('1 other')).toBeVisible();

  // "Start over" empties the job and brings the drop panel back.
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(page.getByRole('button', { name: 'Choose files' })).toBeFocused();
  await expect(page.getByRole('heading', { name: '2 files', exact: true })).toHaveCount(0);

  // On the next visit the list of changes and the options are as they were left.
  await page.reload();
  await addFiles(page, page.getByRole('button', { name: 'Choose files' }), fixture(source));
  await expect(page.getByLabel('Find', { exact: true }).first()).toHaveValue(ACME.find);
  await expect(page.getByLabel('Replace with', { exact: true }).first()).toHaveValue(ACME.replace);
  await expect(page.getByRole('button', { name: 'Whole word' }).first()).toHaveAttribute('aria-pressed', 'true');
  await page.getByText('Options', { exact: true }).click();
  await expect(notes).not.toBeChecked();
  await preview(page, foundSentence(withoutNotes.matches.length, 1, 1));

  expect(errors).toEqual([]);
});

test('a whole job runs with the network switched off', async ({ page, context }) => {
  const errors = watchForErrors(page);
  const paths = ['Offer letter.docx', 'Offices.pptx', 'Suppliers.xlsx'];
  const sources = [
    'Company files/Letters/Offer letter.docx',
    'Company files/Presentations/Offices.pptx',
    'Company files/Finance/Suppliers.xlsx',
  ];
  const reports = await scannedFixtures(sources, [ACME]);
  const matchCount = reports.reduce((sum, report) => sum + report.matches.length, 0);

  // Everything the tool needs has arrived once the page has gone quiet and the engine has its script.
  // On a busy machine a worker can take a moment to ask for it, with nothing on the network
  // meanwhile, so the network going quiet is not waited for alone.
  const engine = page.waitForResponse((response) => /replace\.worker[^/]*\.js$/.test(response.url()));
  await page.goto('/batch-replace/', { waitUntil: 'networkidle' });
  await (await engine).finished();
  await context.setOffline(true);

  await addFiles(page, page.getByRole('button', { name: 'Choose files' }), sources.map(fixture));
  await typeRule(page, 0, ACME);
  await preview(page, foundSentence(matchCount, 3, 3));
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Replace and download' }).click();
  const archive = await openDownload(await downloading);

  expect(entryNames(archive)).toEqual([...paths, 'changes.csv', 'not-changed.csv']);
  for (const path of paths) {
    expect((await scanned(await archive.blob(path), path, [ACME])).matches).toEqual([]);
  }
  expect(errors).toEqual([]);
});
