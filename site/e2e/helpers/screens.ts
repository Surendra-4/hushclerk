import type { Locator, Page } from '@playwright/test';
import { sampleOlm } from '../fixtures/mail/sample-mail';
import { mintTestLicence } from './licence';
import { expect } from './test';
import { choose, chooseButton, fixture, holdSamples, madeUp, openSample, openTool, refuseSamples, still, trySample, workspace } from './tool-page';

/**
 * Every screen a visitor can come to, reached the way a visitor reaches it: a walk through each tool and
 * each page that has more than one state, which stops at every state to have it looked at. What is looked
 * at is the business of the spec that takes the walk: the accessibility rules, or how it fits a window.
 */

/** Called at every state, with what the state is. */
export type Look = (state: string) => Promise<void>;

export interface Walk {
  name: string;
  go: (page: Page, look: Look) => Promise<void>;
}

const side = (page: Page): Locator => page.locator('.workspace-side');
const button = (page: Page, name: string | RegExp): Locator => page.getByRole('button', { name, exact: typeof name === 'string' });

async function lookStill(page: Page, look: Look, state: string): Promise<void> {
  await still(page);
  await look(state);
}

/** The opening panel in the states it has in every tool, up to a refused file. */
async function start(page: Page, path: string, look: Look, wrong: Parameters<typeof choose>[2], refusal: string): Promise<void> {
  await openTool(page, path);
  await look('the opening panel');

  const letThrough = await refuseSamples(page);
  await trySample(page).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await lookStill(page, look, 'a sample that could not be fetched');
  await letThrough();

  const release = await holdSamples(page);
  await trySample(page).click();
  await expect(page.getByText('Fetching the sample')).toBeVisible();
  await look('a sample on its way');
  await button(page, 'Cancel').click();
  await release();

  await choose(page, chooseButton(page), wrong);
  await expect(page.getByText(refusal)).toBeVisible();
  await lookStill(page, look, 'a file that cannot be used');
}

/** Presses a button that downloads, and waits for the word that it did. */
async function download(page: Page, pressed: Locator): Promise<void> {
  const started = page.waitForEvent('download');
  await pressed.click();
  await started;
  await expect(page.locator('.side-outcome').getByText(/ was downloaded$/)).toBeVisible();
}

/** Enters a key in the licence dialog, which is open, and closes it. */
async function enterKey(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill(await mintTestLicence(['all'], 'month'));
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
}

const find = (page: Page): Locator => page.getByLabel('Find', { exact: true });
const replacement = (page: Page): Locator => page.getByLabel('Replace with', { exact: true });

const batchReplace: Walk = {
  name: 'Batch Replace',
  go: async (page, look) => {
    await openTool(page, '/batch-replace/');
    await look('the opening panel');
    await openSample(page, '/batch-replace/');
    await look('the sample files');

    await button(page, /^Add more/).click();
    await expect(page.getByRole('menuitem', { name: 'A folder' })).toBeVisible();
    await lookStill(page, look, 'the menu “Add more”');
    await page.keyboard.press('Escape');

    await page.getByText('Options', { exact: true }).click();
    await expect(page.getByText('Include link addresses')).toBeVisible();
    await lookStill(page, look, 'the options, unfolded');

    await button(page, 'Preview changes').click();
    await expect(page.getByText(/matches in all 3 files$/)).toBeVisible();
    await lookStill(page, look, 'the matches');
    await page.getByRole('grid').press('ArrowDown');
    await look('the matches, with a row selected');

    await find(page).nth(2).fill('(');
    await button(page, 'Pattern').nth(2).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await lookStill(page, look, 'a pattern that cannot be read, and matches out of date');
    await button(page, 'Clear all').click();
    await lookStill(page, look, '“Clear all”, which asks once more');
    await button(page, 'Keep').click();
    await find(page).nth(2).fill('');

    // The changes are as they were when the matches were found, which count again.
    await expect(button(page, 'Replace and download')).toBeEnabled();
    await download(page, button(page, 'Replace and download'));
    await lookStill(page, look, 'the download');

    await button(page, 'Start over').click();
    await expect(trySample(page)).toBeVisible();
    await choose(page, button(page, 'Choose a folder'), fixture('replace/Company files'));
    await expect(page.getByRole('heading', { name: '8 files', exact: true })).toBeVisible();
    await find(page).nth(0).fill('nothing like this');
    await replacement(page).nth(0).fill('whatever');
    await button(page, 'Preview changes').click();
    await expect(page.getByText('No matches in 8 files', { exact: true })).toBeVisible();
    await lookStill(page, look, 'no matches');
    await button(page, 'Only files with matches').click();
    await expect(page.getByRole('heading', { name: 'No matches', exact: true })).toBeVisible();
    await lookStill(page, look, 'no file to list');
    await button(page, 'Only files with matches').click();

    await button(page, /^Add more/).click();
    await choose(page, page.getByRole('menuitem', { name: 'Files' }), madeUp('old letter.doc', 'not a file of today'));
    await expect(page.getByRole('heading', { name: '9 files', exact: true })).toBeVisible();
    await find(page).nth(0).fill('Acme Pvt Ltd');
    await button(page, 'Preview again').click();
    await expect(page.getByRole('heading', { name: 'Things to check' })).toBeVisible();
    await expect(button(page, 'Replace and download')).toBeEnabled();
    await button(page, 'Replace and download').click();
    await expect(page.locator('.unlock')).toBeVisible();
    await lookStill(page, look, 'the end of the free part, with things to check');
  },
};

const accessToExcel: Walk = {
  name: 'Access to Excel',
  go: async (page, look) => {
    await start(page, '/access-to-excel/', look, madeUp('budget.xlsx', 'not a database'), 'budget.xlsx is not an Access database.');
    await choose(page, chooseButton(page), fixture('access/members-password.mdb'));
    await expect(page.getByLabel('Password')).toBeVisible();
    await lookStill(page, look, 'a database that asks for its password');
    await page.getByLabel('Password').fill('not the password');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toBeVisible();
    await lookStill(page, look, 'a password that is wrong');

    await openSample(page, '/access-to-excel/');
    await expect(page.locator('.grid-row[aria-busy]')).toHaveCount(0);
    await look('the sample database');
    await button(page, 'Chosen tables').click();
    await lookStill(page, look, 'the tables to choose from');
    await button(page, 'All tables').click();
    await download(page, side(page).getByRole('button', { name: /^Download/ }));
    await lookStill(page, look, 'the download');

    await choose(page, button(page, 'Open another file'), fixture('access/every-type.accdb'));
    await expect(page.locator('.unlock')).toBeVisible();
    await lookStill(page, look, 'the end of the free part');
    for (const [name, title] of [
      ['Empty table', 'This table has no rows'],
      ['Remote orders', 'Remote orders is a linked table'],
    ] as const) {
      const list = page.getByRole('listbox', { name: 'Tables' });
      if (await list.isVisible()) await list.getByRole('option', { name: new RegExp(`^${name}`) }).click();
      else await page.getByLabel('Table', { exact: true }).selectOption(name);
      await expect(page.getByRole('heading', { name: title })).toBeVisible();
      await lookStill(page, look, title);
    }
  },
};

const messages = (page: Page): Locator => page.getByRole('grid', { name: 'Messages' });

const mail: Walk = {
  name: 'Mailbox Converter',
  go: async (page, look) => {
    await start(page, '/olm-converter/', look, madeUp('backup.pst', 'not an archive'), 'backup.pst is an Outlook for Windows data file.');
    await openSample(page, '/olm-converter/');
    await expect(page.locator('.grid-row[aria-busy]')).toHaveCount(0);
    await look('the sample mailbox');
    await messages(page).locator('[data-row="0"]').click();
    await expect(page.locator('.mail-article')).toBeVisible();
    await lookStill(page, look, 'a message');

    const archive = madeUp('Ada Osei.olm', new Uint8Array(await (await sampleOlm()).arrayBuffer()));
    await choose(page, button(page, 'Open another file'), archive);
    await expect(page.locator('.unlock')).toBeVisible();
    await lookStill(page, look, 'the end of the free part');
    await page.getByRole('searchbox').fill('nothing like this');
    await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
    await lookStill(page, look, 'a filter that finds nothing');
    await page.getByRole('searchbox').fill('');
    const folders = page.getByRole('navigation', { name: 'Folders' });
    if (await folders.isVisible()) await folders.getByRole('button', { name: 'Drafts' }).click();
    else await page.getByLabel('Folder', { exact: true }).selectOption({ label: await page.locator('option', { hasText: 'Drafts' }).innerText() });
    await expect(page.getByRole('heading', { name: 'No messages' })).toBeVisible();
    await lookStill(page, look, 'a folder without messages');
    await button(page, 'Whole mailbox').click();
    await download(page, side(page).getByRole('button', { name: /^Download the first/ }));
    await lookStill(page, look, 'the download');
  },
};

const looseMail: Walk = {
  name: 'loose messages',
  go: async (page, look) => {
    const message = [
      'From: Ada Osei <ada@northwind.example>',
      'To: Jan Nowak <jan@contoso.example>',
      'Subject: The report',
      'Date: Tue, 19 Mar 2024 10:00:00 +0000',
      'MIME-Version: 1.0',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Here is <a href="https://northwind.example/report">the report</a>.</p>',
    ].join('\r\n');
    await openTool(page, '/msg-to-pdf/');
    await choose(page, chooseButton(page), [madeUp('report.eml', message), madeUp('photo.jpg', 'not a message')]);
    await expect(workspace(page)).toBeVisible();
    await lookStill(page, look, 'messages, and a file that was left out');
    await messages(page).locator('[data-row="0"]').click();
    const link = page.locator('.mail-frame').contentFrame().getByText('the report');
    await expect(link).toBeVisible();
    // The links of a message answer once it has been given its styles.
    await expect(page.locator('.mail-frame-box')).toHaveAttribute('data-ready', '');
    // Not forced: the frame has no height until it is fitted to the message, and a forced press misses it.
    await link.click();
    await expect(page.getByRole('group', { name: 'Link in this message' })).toBeVisible();
    await lookStill(page, look, 'a link in a message');
  },
};

const scheduleViewer: Walk = {
  name: 'Schedule Viewer',
  go: async (page, look) => {
    await start(page, '/xer-viewer/', look, madeUp('plan.mpp', 'not a schedule'), 'plan.mpp is a Microsoft Project file.');
    await openSample(page, '/xer-viewer/');
    const table = page.getByRole('treegrid', { name: 'Activities' });
    await expect(table.locator('[aria-busy]')).toHaveCount(0);
    await look('the sample schedule');
    await table.press('ArrowDown');
    await look('the schedule, with a band selected');
    await table.locator('[data-row]:not(.xer-band)').first().click();
    await look('the schedule, with an activity selected');
    for (const control of ['Mark critical activities', 'Show what drives this', 'Add the other version', 'Download Excel workbook'] as const) {
      await side(page).getByRole(control === 'Mark critical activities' ? 'switch' : 'button', { name: control }).click();
      await expect(page.locator('.unlock')).toBeVisible();
      await lookStill(page, look, `the end of the free part, at “${control}”`);
    }
    await page.getByLabel('Activity ID or name').fill('nothing like this');
    await expect(page.getByRole('heading', { name: 'No activity matches' })).toBeVisible();
    await lookStill(page, look, 'a search that finds nothing');
    await page.getByLabel('Activity ID or name').fill('');

    await button(page, 'Enter a licence key').click();
    await enterKey(page);
    await choose(page, button(page, 'Open another file'), fixture('xer/synthetic.xer'));
    await expect(page.getByText(/could not be read as written$/)).toBeVisible();
    await page.getByText(/could not be read as written$/).click();
    await lookStill(page, look, 'a schedule with parts that could not be read');
    await page.getByRole('switch', { name: 'Mark critical activities' }).check();
    await table.getByRole('gridcell', { name: /^A1090/ }).click();
    await button(page, 'Show what drives this').click();
    await expect(page.locator('.xer-chain')).toBeVisible();
    await lookStill(page, look, 'the critical path and what drives an activity');
    await choose(page, button(page, 'Add the other version'), fixture('xer/synthetic.xer'));
    await expect(button(page, 'Remove the comparison')).toBeVisible();
    await lookStill(page, look, 'a comparison');
    await download(page, side(page).getByRole('button', { name: 'Download Excel workbook' }));
    await lookStill(page, look, 'the download');
  },
};

const payslipSplit: Walk = {
  name: 'PayslipSplit',
  go: async (page, look) => {
    await start(page, '/payslip-splitter/', look, madeUp('payroll.xlsx', 'not a PDF'), 'payroll.xlsx');
    await openTool(page, '/payslip-splitter/');
    await choose(page, chooseButton(page), madeUp('payroll.pdf', 'not a PDF either'));
    await expect(page.getByText('payroll.pdf is not a PDF.')).toBeVisible();
    await lookStill(page, look, 'a PDF that is not one');

    await openSample(page, '/payslip-splitter/');
    await expect(button(page, 'Split and download')).toBeEnabled();
    await lookStill(page, look, 'the split of the sample');
    await page.getByRole('grid').press('ArrowDown');
    await expect(page.locator('.payslip-page-view img')).toBeVisible();
    await lookStill(page, look, 'a page of the PDF');
    await page.getByRole('switch', { name: /^Lock each payslip/ }).check();
    await expect(page.locator('.unlock')).toBeVisible();
    await lookStill(page, look, 'the end of the free part');
    await button(page, 'Enter a licence key').click();
    await enterKey(page);
    await expect(page.getByText('Password column')).toBeVisible();
    await lookStill(page, look, 'the settings for the passwords');
    await page.getByLabel('Pattern', { exact: true }).fill('{nothing}');
    await expect(page.getByRole('alert')).toBeVisible();
    await lookStill(page, look, 'a pattern that names no column');
    await page.getByLabel('Pattern', { exact: true }).fill('{name}.pdf');
    await download(page, button(page, 'Split and download'));
    await lookStill(page, look, 'the download');
  },
};

const licence: Walk = {
  name: 'the licence dialog',
  go: async (page, look) => {
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.getByRole('banner').getByRole('button', { name: 'Licence key', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Licence key' });
    await expect(dialog).toBeVisible();
    await lookStill(page, look, 'without a key');
    await dialog.getByRole('textbox').fill('ODT1.this-is-not-a-key');
    await button(page, 'Use this key').click();
    await expect(dialog.getByRole('alert')).toBeVisible();
    await lookStill(page, look, 'a key that is turned down');
    await dialog.getByRole('textbox').fill(await mintTestLicence(['all'], 'month'));
    await button(page, 'Use this key').click();
    await expect(dialog.getByText('Key accepted')).toBeVisible();
    await lookStill(page, look, 'a key that is accepted');
    await button(page, 'Remove this key').click();
    await expect(dialog.getByText('The key was removed from this browser.')).toBeVisible();
    await lookStill(page, look, 'a key that was removed');
  },
};

const pricing: Walk = {
  name: 'the pricing page',
  go: async (page, look) => {
    await page.goto('/pricing/', { waitUntil: 'networkidle' });
    await look('as it opens');
    await page.locator('[data-currency-switch]').click();
    await lookStill(page, look, 'in the other currency');
    const panel = page.locator('#licence');
    await panel.getByRole('textbox').fill('ODT1.this-is-not-a-key');
    await panel.getByRole('button', { name: 'Use this key' }).click();
    await expect(panel.getByRole('alert')).toBeVisible();
    await lookStill(page, look, 'a key that is turned down');
    await panel.getByRole('textbox').fill(await mintTestLicence(['all'], 'week'));
    await panel.getByRole('button', { name: 'Use this key' }).click();
    await expect(panel.getByText('Key accepted')).toBeVisible();
    await lookStill(page, look, 'a key that is accepted');
  },
};

const privacy: Walk = {
  name: 'the privacy page',
  go: async (page, look) => {
    const foot = page.locator('.saved-foot');
    await page.goto('/privacy/', { waitUntil: 'networkidle' });
    await expect(foot.getByText('Nothing is saved in this browser now.')).toBeVisible();
    await look('with nothing saved');

    // One thing of each kind, as the tools and the pages leave them.
    await page.evaluate((key) => {
      localStorage.setItem('odt.license', key);
      localStorage.setItem('odt.replace.settings', '{}');
      localStorage.setItem('odt.currency', 'INR');
    }, await mintTestLicence(['all'], 'month'));
    await page.reload({ waitUntil: 'networkidle' });
    await expect(page.locator('.saved-list').getByText('Saved', { exact: true })).toHaveCount(3);
    await lookStill(page, look, 'with most of the list saved');
    await button(page, 'Remove all of it').click();
    await expect(foot.getByRole('button', { name: 'Keep' })).toBeVisible();
    await lookStill(page, look, 'the question before it is removed');
    await foot.getByRole('button', { name: 'Remove', exact: true }).click();
    await expect(foot.getByText('Nothing is saved in this browser now', { exact: true })).toBeVisible();
    await lookStill(page, look, 'what was removed');
  },
};

export const walks: readonly Walk[] = [
  batchReplace,
  accessToExcel,
  mail,
  looseMail,
  scheduleViewer,
  payslipSplit,
  licence,
  pricing,
  privacy,
];
