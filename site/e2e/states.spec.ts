import { createZip } from '@odt/zip';
import type { Locator, Page } from '@playwright/test';
import { NOT_STARTED } from '../src/ui/problem';
import { faintText } from './helpers/axe';
import { manyMessagesOlm, sampleMbox } from './fixtures/mail/sample-mail';
import { mintTestLicence } from './helpers/licence';
import { expect, test } from './helpers/test';
import { choose, chooseButton, fixture, madeUp, openSample, openTool, workspace } from './helpers/tool-page';

/**
 * What a visitor meets when there is nothing to show or something is wrong: files that are empty, are not
 * what their name says or are locked, a tool that could not be fetched, a job that was given up and a
 * download that failed. Each is said in the site's own words, names the file and says what to do.
 */

/** What no visitor should read: the words of a program about itself. */
const RAW = /undefined|null|NaN|\[object|Exception|\bat \w+\.|Error:|TypeError|RangeError|Cannot read|Unexpected token|Failed to/;

const alert = (page: Page): Locator => page.getByRole('alert');

async function expectSaid(page: Page, message: string, advice: RegExp): Promise<void> {
  await expect(alert(page)).toContainText(message);
  await expect(alert(page)).toContainText(advice);
  expect(await alert(page).innerText()).not.toMatch(RAW);
  // The tool is ready for the next file.
  await expect(workspace(page)).toHaveCount(0);
  await expect(chooseButton(page)).toBeEnabled();
}

for (const [path, name, content, message, advice] of [
  ['/access-to-excel/', 'records.accdb', '', 'records.accdb is empty.', /There is nothing in it to read/],
  ['/access-to-excel/', 'records.accdb', 'not a database', 'records.accdb is not an Access database.', /Choose a file whose name ends in/],
  ['/access-to-excel/', 'records.zip', 'PK', 'records.zip is a ZIP file.', /Unzip it first/],
  ['/access-to-excel/', 'records.laccdb', 'lock', 'records.laccdb is a lock file, not the database itself.', /Choose the file with the same name/],
  ['/olm-converter/', 'Mail.olm', '', 'Mail.olm is empty.', /There is nothing in it to read/],
  ['/olm-converter/', 'Mail.olm', 'not an archive', 'Mail.olm is not an Outlook for Mac archive.', /Choose the \.olm file/],
  ['/mbox-viewer/', 'All mail.mbox', '', 'All mail.mbox is empty.', /There is nothing in it to read/],
  ['/mbox-viewer/', 'All mail.mbox', 'Dear Sir or Madam', 'All mail.mbox is not an mbox file.', /Choose a file whose name ends in \.mbox/],
  ['/mbox-viewer/', 'takeout.zip', 'PK', 'takeout.zip is still packed.', /Unpack it first/],
  ['/mbox-to-pdf/', 'All mail.mbox', '', 'All mail.mbox is empty.', /There is nothing in it to read/],
  ['/msg-to-pdf/', 'Order.msg', '', 'Order.msg is empty.', /There is nothing in it to read/],
  ['/msg-to-pdf/', 'Order.msg', 'Dear Sir or Madam', 'Order.msg is not an Outlook message file.', /Add the \.msg files/],
  ['/msg-to-pdf/', 'photo.jpg', 'a picture', 'photo.jpg is not an email message file.', /Add Outlook \.msg files or \.eml files/],
  ['/xer-viewer/', 'plan.xer', '', 'plan.xer is empty.', /There is nothing in it to read/],
  ['/xer-viewer/', 'plan.xer', 'Minutes of a meeting', 'plan.xer is not a P6 schedule export.', /Choose the \.xer file/],
  ['/xer-viewer/', 'plan.zip', 'PK', 'plan.zip is a ZIP file.', /Unzip it first/],
] as const) {
  test(`${path} says what is wrong with ${name}${content === '' ? ', which is empty' : ''}`, async ({ page }) => {
    await openTool(page, path);
    await choose(page, chooseButton(page), madeUp(name, content));
    await expectSaid(page, message, advice);
  });
}

test('an archive without mail in it says what it holds in its place', async ({ page }) => {
  const data = new TextEncoder().encode('<?xml version="1.0"?><contacts/>');
  const archive = await createZip([{ name: 'Accounts/ada@northwind.example/Address Book/Contacts.xml', data }]);
  await openTool(page, '/olm-converter/');
  await choose(page, chooseButton(page), madeUp('Contacts.olm', new Uint8Array(await archive.arrayBuffer())));
  await expectSaid(page, 'Contacts.olm holds no mail.', /only contacts, calendars, tasks or notes/);
});

test('Batch Replace names each file it cannot use, with the reason, and goes on with the others', async ({ page }) => {
  /** How an old Office file and a locked one both begin. */
  const compound = Uint8Array.of(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Uint8Array(504));
  await openTool(page, '/batch-replace/');
  await choose(page, chooseButton(page), fixture('replace/Company files/Letters/Offer letter.docx'));
  await expect(workspace(page)).toBeVisible();
  await page.getByRole('button', { name: /^Add more/ }).click();
  await choose(page, page.getByRole('menuitem', { name: 'Files' }), [
    madeUp('empty.docx', ''),
    madeUp('locked.docx', compound),
    madeUp('old.doc', compound),
    madeUp('photo.jpg', 'a picture'),
  ]);
  await page.getByLabel('Find', { exact: true }).fill('Acme Pvt Ltd');
  await page.getByRole('button', { name: 'Preview changes' }).click();
  await expect(page.getByRole('button', { name: 'Replace and download' })).toBeEnabled();
  const checks = page.locator('.replace-checks');
  for (const [name, reason] of [
    ['empty.docx', 'This file is damaged and could not be read'],
    ['locked.docx', 'This file is protected with a password'],
    ['old.doc', 'This file is in the .doc format, which cannot be changed here'],
    ['photo.jpg', 'This is not a Word, PowerPoint or Excel file'],
  ]) {
    await expect(checks.locator('.replace-check-list > li').filter({ hasText: name })).toContainText(reason);
  }
  expect(await checks.innerText()).not.toMatch(RAW);
});

test('only files that cannot be used: the tool says so and has nothing to press', async ({ page }) => {
  await openTool(page, '/batch-replace/');
  await choose(page, chooseButton(page), madeUp('photo.jpg', 'a picture'));
  await expect(page.getByRole('grid', { name: 'Files' }).getByText('Left out', { exact: true })).toBeVisible();
  await page.getByLabel('Find', { exact: true }).fill('Acme');
  await expect(page.getByText('None of these files is a Word, PowerPoint or Excel file.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview changes' })).toBeDisabled();
});

/** The engine of a tool: what does the work, in a script of its own. */
const isEngine = ({ pathname }: URL): boolean => /\.worker[^/]*\.js$/.test(pathname);

test.describe('an engine that could not be fetched', () => {
  for (const [path, file] of [
    ['/access-to-excel/', madeUp('records.accdb', 'whatever')],
    ['/mbox-viewer/', madeUp('All mail.mbox', sampleMbox())],
    ['/xer-viewer/', fixture('xer/synthetic.xer')],
  ] as const) {
    test(`is what ${path} says when a file is added`, async ({ page }) => {
      await page.route(isEngine, (route) => route.abort());
      await openTool(page, path);
      await choose(page, chooseButton(page), file);
      await expectSaid(page, NOT_STARTED.message, /Check your internet connection, reload this page/);
    });
  }

  test('is what Batch Replace says when the changes are to be previewed', async ({ page }) => {
    await page.route(isEngine, (route) => route.abort());
    await openTool(page, '/batch-replace/');
    await choose(page, chooseButton(page), fixture('replace/Company files/Letters/Offer letter.docx'));
    await page.getByLabel('Find', { exact: true }).fill('Acme');
    await page.getByRole('button', { name: 'Preview changes' }).click();
    await expect(alert(page)).toContainText(NOT_STARTED.message);
  });

  test('is what PayslipSplit says where the PDF would be', async ({ page }) => {
    await page.route(isEngine, (route) => route.abort());
    await openTool(page, '/payslip-splitter/');
    await choose(page, chooseButton(page), fixture('payslip/payroll.pdf'));
    await expect(alert(page).first()).toContainText(NOT_STARTED.message);
  });
});

/** A message with a link in it, as a file. */
const letter = madeUp(
  'report.eml',
  [
    'From: Ada Osei <ada@northwind.example>',
    'To: Jan Nowak <jan@contoso.example>',
    'Subject: The report',
    'Date: Tue, 19 Mar 2024 10:00:00 +0000',
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset=utf-8',
    '',
    '<p>Here is <a href="https://northwind.example/report">the report</a>.</p>',
  ].join('\r\n'),
);

/** Opens the message, and presses its link: in the text, or where the browser needs one on the cover over it. */
async function pressLink(page: Page): Promise<Locator> {
  await openTool(page, '/msg-to-pdf/');
  await choose(page, chooseButton(page), letter);
  await page.getByRole('grid', { name: 'Messages' }).locator('[data-row="0"]').click();
  await expect(page.locator('.mail-frame-box')).toHaveAttribute('data-ready', '');
  const cover = page.getByRole('group', { name: 'Links in this message' }).getByRole('link');
  const inText = page.locator('.mail-frame').contentFrame().getByRole('link', { name: 'the report' });
  await ((await cover.count()) > 0 ? cover : inText).click();
  const bar = page.getByRole('group', { name: 'Link in this message' });
  await expect(bar).toBeVisible();
  return bar;
}

for (const reducedMotion of ['reduce', 'no-preference'] as const) {
  test.describe(reducedMotion === 'reduce' ? 'with less movement asked for' : 'with movement', () => {
    test.use({ contextOptions: { reducedMotion } });

    test('the words of a message can be read, and still once a link in it is pressed', async ({ page }) => {
      await pressLink(page);
      const words = page.locator('.mail-frame').contentFrame().locator('p');
      await expect(words).toHaveText('Here is the report.');
      const ink = await words.evaluate((each) => getComputedStyle(each).color);
      expect(ink).toBe(await page.locator('.mail-subject').evaluate((each) => getComputedStyle(each).color));
      expect(await faintText(page)).toEqual([]);
    });
  });
}

test('an address that the browser does not let be copied is selected, and that is said', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new DOMException('No', 'NotAllowedError')) } });
  });
  const bar = await pressLink(page);
  const words = bar.getByRole('status').filter({ hasText: 'Your browser did not allow that.' });
  await expect(words).toHaveCount(0);
  await bar.getByRole('button', { name: 'Copy address' }).click();
  await expect(words).toHaveText('Your browser did not allow that. The address is selected now, so you can copy it yourself.');
  expect(await page.evaluate(() => String(getSelection()))).toBe('https://northwind.example/report');
  await expect(bar.getByRole('button', { name: 'Copied' })).toHaveCount(0);
});

test('an export that is given up leaves everything as it was, and nothing is downloaded', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all']));
  let downloads = 0;
  page.on('download', () => downloads++);
  await openTool(page, '/olm-converter/');
  await choose(page, chooseButton(page), madeUp('Large.olm', new Uint8Array(await (await manyMessagesOlm(3000)).arrayBuffer())));
  await page.getByLabel('Format').selectOption('pdf');
  const start = page.locator('.side-actions').getByRole('button', { name: /^Download/ });
  await start.click();
  await page.locator('.side-actions').getByRole('button', { name: 'Cancel' }).click();
  await expect(start).toBeEnabled();
  await expect(start).toBeFocused();
  await expect(alert(page)).toHaveCount(0);
  await expect(page.getByText(/ was downloaded$/)).toHaveCount(0);
  expect(downloads).toBe(0);
});

test('a PDF whose fonts could not be fetched says so, and the workbook still comes', async ({ page }) => {
  await page.addInitScript((key) => localStorage.setItem('odt.license', key), await mintTestLicence(['all']));
  await page.route(({ pathname }) => pathname.includes('noto-sans'), (route) => route.abort());
  await openSample(page, '/xer-viewer/');
  await page.getByRole('button', { name: 'PDF', exact: true }).click();
  await page.getByRole('button', { name: 'Download PDF' }).click();
  await expect(alert(page)).toContainText('The fonts for the PDF could not be fetched.');
  expect(await alert(page).innerText()).not.toMatch(RAW);

  await page.getByRole('button', { name: 'Excel workbook', exact: true }).click();
  const started = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download Excel workbook' }).click();
  await started;
  await expect(alert(page)).toHaveCount(0);
});

test('an address that leads nowhere says so, and leads on to every tool', async ({ page }) => {
  for (const path of ['/no-such-page/', '/batch-replace/no-such-part/']) {
    expect((await page.goto(path))?.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('This page does not exist');
    await expect(page.getByRole('main').getByRole('link')).toHaveCount(8);
  }
});
