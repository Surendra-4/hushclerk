import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { formatBytes } from '@odt/app-kit';
import { openEmlFiles } from '@odt/mail/eml';
import { exportMailbox } from '@odt/mail/export';
import type { ExportRequest } from '@odt/mail/export';
import { openMbox } from '@odt/mail/mbox';
import type { MailFolder, MailMessage, MailSummary, Mailbox } from '@odt/mail/model';
import { openMsgFiles } from '@odt/mail/msg';
import { openOlm } from '@odt/mail/olm';
import { openZip } from '@odt/zip';
import type { Download, Locator, Page } from '@playwright/test';
import { olmConverter } from '../src/content/olm-converter';
import { FREE_EXPORT_LIMIT } from '../src/tools/mail/limits';
import { addressText, fullDate, listDate, messages, senderText } from '../src/tools/mail/words';
import { formatCount } from '../src/ui/format-count';
import {
  CONTRACT,
  FIGURES,
  FIGURES_MESSAGE,
  LOGO,
  LUNCH_MESSAGE,
  MBOX_MESSAGES,
  REPORT_LINK,
  TRACKER,
  emlOf,
  manyMessagesOlm,
  sampleEmls,
  sampleMbox,
  sampleOlm,
} from './fixtures/mail/sample-mail';
import type { SampleMessage } from './fixtures/mail/sample-mail';
import { mintTestLicence } from './helpers/licence';
import { patience } from './helpers/patience';
import { expect, test } from './helpers/test';

/** The visitor's clock, far from UTC on purpose: dates on screen and in file names must be told by it. */
const ZONE = 'Asia/Kolkata';
test.use({ timezoneId: ZONE });

/** Real Outlook message files, kept on the build server and never committed. */
const MSG_CORPUS = fileURLToPath(new URL('../../packages/mail/corpus/msg/', import.meta.url));

interface PickedFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const picked = (name: string, data: Uint8Array | string): PickedFile => ({
  name,
  mimeType: 'application/octet-stream',
  buffer: typeof data === 'string' ? Buffer.from(data, 'latin1') : Buffer.from(data),
});

async function bytesOf(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

function watchForErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

/**
 * What the console holds once the figures message has been opened: nothing, but for one line in
 * WebKit. DOMPurify parses a message in a document that is never shown, and WebKit alone holds the
 * page's policy against a style attribute there. Nothing is lost by it: the tool reads the text of
 * the attribute and applies it to the frame itself, which the tests see in the colours on screen.
 *
 * It is one line because the message has one style attribute, with no spaces around its value:
 * DOMPurify would set a value it has trimmed again, and have it refused again. A style refused on
 * the page would be told in the same words, and be a line too many.
 */
function consoleAfterFigures(browserName: string): string[] {
  const refused =
    "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src " +
    'directive of the Content Security Policy.';
  return browserName === 'webkit' ? [refused] : [];
}

/** Loads a mail page and waits until the tool has taken over from the page as the server drew it. */
async function openTool(page: Page, path: string): Promise<void> {
  await page.goto(path, { waitUntil: 'networkidle' });
  await expect(page.locator('main astro-island[ssr]')).toHaveCount(0);
}

/** Presses what opens the file dialog and picks `files` in it. */
async function chooseFiles(page: Page, opener: Locator, files: PickedFile[]): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await opener.click();
  await (await chooser).setFiles(files);
}

/** Presses a button that downloads, and hands back the file's name and contents. */
async function download(page: Page, button: Locator): Promise<{ name: string; file: Blob }> {
  const started = page.waitForEvent('download');
  await button.click();
  const saved: Download = await started;
  return { name: saved.suggestedFilename(), file: new Blob([await readFile(await saved.path())]) };
}

const grid = (page: Page): Locator => page.getByRole('grid', { name: 'Messages' });
const folders = (page: Page): Locator => page.getByRole('navigation', { name: 'Folders' });
const reading = (page: Page): Locator => page.getByRole('region', { name: 'Message', exact: true });
const exportPanel = (page: Page): Locator => page.getByRole('complementary', { name: 'Export' });

/** A folder as the tree shows it: its name, then its count for those who cannot see the layout. */
const folderText = (folder: MailFolder): string =>
  folder.messageCount === 0 ? folder.name : `${folder.name}${formatCount(folder.messageCount)} messages`;

/** A row as the list shows it: the tick box, sender over subject, and the date with the paperclip's words. */
const rowText = (row: MailSummary): string[] => [
  '',
  `${senderText(row.from) || '(no sender)'}${row.subject || '(no subject)'}`,
  `${listDate(row.date, ZONE)}${row.attachmentCount > 0 ? 'Has attachments' : ''}`,
];

/** The text of every cell of the list's row `index`, once the row has arrived from the worker. */
async function shownRow(page: Page, index: number): Promise<string[]> {
  const row = grid(page).locator(`[data-row="${index}"]`);
  await expect(row).not.toHaveAttribute('aria-busy', 'true');
  return row.getByRole('gridcell').allTextContents();
}

/** Opens the message of a row and waits for the reading pane to show the whole of it, not only its subject. */
async function openRow(page: Page, index: number, subject: string): Promise<void> {
  await grid(page).locator(`[data-row="${index}"] .mail-row-subject`).click();
  await expect(reading(page).getByRole('article').getByRole('heading', { name: subject, exact: true })).toBeVisible();
}

/**
 * What the frame of the open message holds, read from the page around it. The frame can run no
 * script, so nothing is evaluated inside it: the page reaches in, as the tool itself does. No
 * locator looks into the frame either. It would leave listeners of Playwright's own there, and
 * WebKit prints an error whenever the mouse then passes over the message.
 */
async function frameFacts(page: Page) {
  return page.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Message body"]');
    const doc = frame?.contentDocument ?? null;
    const view = frame?.contentWindow ?? null;
    if (doc === null || view === null) throw new Error('The frame of the message cannot be reached');
    const style = (selector: string, property: string): string => {
      const found = doc.querySelector(selector);
      return found === null ? '' : view.getComputedStyle(found).getPropertyValue(property);
    };
    const logo = doc.querySelector<HTMLImageElement>('img[alt="Northwind logo"]');
    return {
      address: view.location.href,
      charset: doc.characterSet,
      title: doc.title,
      forbidden: doc.querySelectorAll('script, form, input, button, style, link, title, meta[http-equiv="refresh"], base').length,
      charsetTags: doc.querySelectorAll('meta[charset]').length,
      sources: [...doc.images].map((image) => image.getAttribute('src')?.split(':')[0] ?? null),
      links: [...doc.links].map((link) => link.getAttribute('href')),
      logoWidth: logo?.naturalWidth ?? 0,
      titleColour: style('.title', 'color'),
      titleFont: style('.title', 'font-family'),
      paragraphColour: style('p[data-style]', 'color'),
      paragraphSize: style('p[data-style]', 'font-size'),
      bannerBackground: style('.banner', 'background-image'),
      background: doc.body.getAttribute('bgcolor'),
      text: doc.body.innerText,
    };
  });
}

/** Waits until the open message is on screen with the picture it carries. */
async function expectLogo(page: Page): Promise<void> {
  await expect(page.locator('iframe[title="Message body"]')).toBeVisible();
  await expect(async () => expect((await frameFacts(page)).logoWidth).toBe(48)).toPass();
}

/**
 * Makes the browser treat the listeners that the page puts on the document of a message as Safari
 * did before WebKit was corrected in November 2026: they are never called. The browsers that run
 * these tests all call them, and Safari's visitors depend on what the tool does when they are not.
 */
async function deafenMessages(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentDocument');
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentDocument', {
      ...own,
      get(this: HTMLIFrameElement) {
        const doc: Document | null = own?.get?.call(this);
        if (doc !== null) doc.addEventListener = () => {};
        return doc;
      },
    });
  });
}

/** The two ways in which the links of a message are answered. See src/tools/mail/body/frame-links.ts. */
const WAYS = [
  { way: 'in the text', covered: false },
  { way: 'through covers, as in Safari before the correction', covered: true },
];

/** What lies over the links of the open message where the page cannot listen inside it: one for each link. */
const covers = (page: Page): Locator =>
  reading(page).getByRole('group', { name: 'Links in this message' }).getByRole('link');

/**
 * Brings what `selector` finds in the open message to the middle of the pane, and says where on the
 * screen the first or the last line of it is once everything stands still.
 */
async function placeInMessage(page: Page, selector: string, line: 'first' | 'last' = 'first'): Promise<{ x: number; y: number }> {
  await expect(page.locator('.mail-frame-box')).toHaveAttribute('data-ready', '');
  return page.evaluate(
    async ([selector, line]) => {
      const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Message body"]');
      const target = frame?.contentDocument?.querySelector(selector) ?? null;
      if (frame === null || target === null) throw new Error(`The message has no ${selector}`);
      // The links answer once they are links in the text, or have their covers.
      const answers = (): boolean =>
        frame.contentDocument?.querySelector('a[role="link"]') !== null || document.querySelector('.mail-link-cover') !== null;
      while (!answers()) await nextFrame();
      const place = (): { x: number; y: number } => {
        const lines = [...target.getClientRects()];
        const inner = line === 'first' ? lines[0] : lines[lines.length - 1];
        const outer = frame.getBoundingClientRect();
        const scale = outer.width / frame.offsetWidth;
        return {
          x: outer.left + (inner.left + inner.width / 2) * scale,
          y: outer.top + (inner.top + inner.height / 2) * scale,
        };
      };
      target.scrollIntoView({ block: 'center' });
      let now = place();
      for (let still = 0; still < 3; ) {
        await nextFrame();
        const next = place();
        still = next.x === now.x && next.y === now.y ? still + 1 : 0;
        now = next;
      }
      return now;
    },
    [selector, line] as const,
  );
}

/** Clicks with the mouse on what `selector` finds in the open message, where a visitor sees it. */
async function clickInMessage(page: Page, selector: string, line: 'first' | 'last' = 'first'): Promise<void> {
  const { x, y } = await placeInMessage(page, selector, line);
  await page.mouse.click(x, y);
}

/** The address of the link that has the focus, be it in the message or a cover over it. */
const focusedLink = (page: Page): Promise<string | null> =>
  page.evaluate(() => {
    const active = document.activeElement;
    if (active instanceof HTMLIFrameElement) return active.contentDocument?.activeElement?.getAttribute('data-href') ?? null;
    return active?.classList.contains('mail-link-cover') ? active.getAttribute('title') : null;
  });

/** The bar that shows where the link just clicked leads. */
const linkBar = (page: Page): Locator => reading(page).getByRole('group', { name: 'Link in this message' });

/** Waits until the bar shows `address` and has the focus, which is the last thing a click on a link brings about. */
async function expectLinkTo(page: Page, address: string): Promise<void> {
  await expect(linkBar(page).locator('.mail-link-address')).toHaveText(address);
  await expect(linkBar(page)).toBeFocused();
}

/** The header of the open message, as label and value pairs. */
async function shownFields(page: Page): Promise<Record<string, string>> {
  const labels = await reading(page).locator('.mail-fields > dt').allTextContents();
  const values = await reading(page).locator('.mail-fields > dd').allTextContents();
  return Object.fromEntries(labels.map((label, index) => [label, values[index]]));
}

function expectedFields(message: MailMessage): Record<string, string> {
  const fields: Record<string, string> = {};
  if (message.from !== null) fields.From = addressText(message.from);
  if (message.to.length > 0) fields.To = message.to.map(addressText).join(', ');
  if (message.cc.length > 0) fields.Cc = message.cc.map(addressText).join(', ');
  if (message.bcc.length > 0) fields.Bcc = message.bcc.map(addressText).join(', ');
  if (message.date !== null) fields.Date = fullDate(message.date, ZONE);
  return fields;
}

/** The names of the files in a ZIP, sorted. */
async function namesIn(zip: Blob): Promise<string[]> {
  return (await openZip(zip)).entries.map((entry) => entry.name).sort();
}

/** What the exporter itself writes for a request, here in Node: the names a download is checked against. */
async function engineNames(mailbox: Mailbox, request: Omit<ExportRequest, 'timeZone'>): Promise<string[]> {
  return namesIn(await exportMailbox(mailbox, { ...request, timeZone: ZONE }));
}

const hasPdfToText = spawnSync('pdftotext', ['-v']).error === undefined;

/** The text of a PDF as poppler reads it. */
async function pdfText(pdf: Uint8Array): Promise<string> {
  const path = join(await mkdtemp(join(tmpdir(), 'mail-e2e-')), 'message.pdf');
  await writeFile(path, pdf);
  return execFileSync('pdftotext', [path, '-'], { encoding: 'utf8' });
}

/** Enters a licence key through the unlock panel's own button. */
async function enterLicence(page: Page, key: string): Promise<void> {
  await exportPanel(page).getByRole('button', { name: 'Enter a licence key' }).click();
  const dialog = page.getByRole('dialog', { name: 'Licence key' });
  await dialog.getByRole('textbox').fill(key);
  await dialog.getByRole('button', { name: 'Use this key' }).click();
  await expect(dialog.getByText('Key accepted')).toBeVisible();
  await page.keyboard.press('Escape');
}

/** Opens the sample archive on the Outlook for Mac page, and the same bytes with the reader here in Node. */
async function openArchive(page: Page): Promise<{ mailbox: Mailbox; inbox: MailFolder; size: number }> {
  const archive = await sampleOlm();
  const mailbox = await openOlm(archive);
  const inbox = mailbox.folders.find((folder) => folder.name === 'Inbox');
  if (inbox === undefined) throw new Error('The sample archive has no Inbox');
  await openTool(page, '/olm-converter/');
  await chooseFiles(page, page.getByRole('button', { name: 'Choose a file' }), [picked('Ada Osei.olm', await bytesOf(archive))]);
  await expect(page.locator('[data-tool-hero]')).toHaveAttribute('data-state', 'working');
  return { mailbox, inbox, size: archive.size };
}

test('an Outlook for Mac archive opens as an inbox that shows what the reader finds', async ({ page, requests, browserName }) => {
  const errors = watchForErrors(page);
  const { mailbox, inbox, size } = await openArchive(page);

  // The bar says what was opened.
  const workspace = page.getByRole('region', { name: 'Ada Osei.olm' });
  await expect(workspace.getByRole('heading', { name: 'Ada Osei.olm' })).toBeVisible();
  await expect(workspace.getByText(`${formatBytes(size)}, ${messages(mailbox.messageCount)}`)).toBeVisible();
  expect(mailbox.messageCount).toBe(46);

  // Every folder the reader finds, in its order, with its count; the inbox is the one on screen.
  await expect(folders(page).getByRole('button')).toHaveText(mailbox.folders.map(folderText));
  await expect(folders(page).getByRole('button', { name: /^Inbox/ })).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.mail-list-status')).toHaveText(messages(inbox.messageCount));

  // The rows are the reader's summaries.
  const rows = await mailbox.list(inbox.id, 0, 4);
  for (const [index, row] of rows.entries()) expect(await shownRow(page, index)).toEqual(rowText(row));
  await expect(grid(page)).toHaveAttribute('aria-rowcount', String(inbox.messageCount + 1));

  // A message with a picture it carries and pictures on the internet.
  const figures = await mailbox.message(rows[0].id);
  await openRow(page, 0, FIGURES_MESSAGE.subject);
  expect(await shownFields(page)).toEqual(expectedFields(figures));
  expect(figures.cc).toHaveLength(1);
  const attachments = reading(page).getByRole('list', { name: '2 attachments' });
  await expect(attachments.getByRole('button')).toHaveText([
    `${LOGO.name}${formatBytes(LOGO.data.length)}`,
    `${FIGURES.name}${formatBytes(FIGURES.data.length)}`,
  ]);

  // The body is in a frame that can run nothing, and holds only what is safe to show.
  const frame = page.locator('iframe[title="Message body"]');
  await expect(frame).toHaveAttribute('sandbox', 'allow-same-origin');
  await expect(page.locator('.mail-frame-box')).toHaveAttribute('data-ready', '');
  await expectLogo(page);
  const facts = await frameFacts(page);
  expect(facts).toMatchObject({
    charset: 'UTF-8',
    title: '',
    forbidden: 0,
    charsetTags: 1,
    // The picture the message carries is shown; the one on the internet has nowhere to load from.
    sources: ['blob', null],
    logoWidth: 48,
    // Nothing in the frame leads anywhere: the page answers for the links.
    links: [],
    // The message's own styles arrive, from its style block and from its elements.
    titleColour: 'rgb(31, 94, 220)',
    paragraphColour: 'rgb(51, 51, 51)',
    paragraphSize: '15px',
    bannerBackground: 'none',
    background: '#ffffff',
  });
  expect(facts.titleFont).toContain('Georgia');
  expect(facts.text).toContain('The figures for the third quarter are attached.');
  expect(facts.text).toContain('Subscribe');
  expect(facts.text).not.toContain('a script ran');
  await expect(reading(page).getByText('Images from the internet are not loaded.')).toBeVisible();

  // A link is shown for what it is, and only the visitor opens it.
  await clickInMessage(page, 'a');
  const link = linkBar(page);
  await expect(link).toContainText(`This link goes to ${REPORT_LINK}`);
  const open = link.getByRole('link', { name: 'Open in a new tab' });
  await expect(open).toHaveAttribute('href', REPORT_LINK);
  await expect(open).toHaveAttribute('target', '_blank');
  await expect(open).toHaveAttribute('rel', 'noopener noreferrer');
  await link.getByRole('button', { name: 'Close' }).click();
  await expect(link).toHaveCount(0);
  await expectLogo(page);

  // Nothing in the message was asked for: not the pictures, not the style sheet, not the link.
  expect(requests.filter((url) => url.includes(TRACKER) || url.includes('northwind.example'))).toEqual([]);

  // A plain-text message keeps its line breaks. A link left open in the message before goes with it.
  await clickInMessage(page, 'a');
  await expectLinkTo(page, REPORT_LINK);
  const lunch = await mailbox.message(rows[1].id);
  await openRow(page, 1, LUNCH_MESSAGE.subject);
  await expect(link).toHaveCount(0);
  expect(await reading(page).locator('pre').evaluate((element) => element.textContent)).toBe(lunch.text);
  expect(lunch.text).toContain('\n  - half past twelve');

  // An attachment is saved byte for byte, under its own name.
  await openRow(page, 2, 'Signed contract');
  const contract = await download(page, reading(page).getByTitle(`Save ${CONTRACT.name}`));
  expect(contract.name).toBe(CONTRACT.name);
  expect(await bytesOf(contract.file)).toEqual(CONTRACT.data);

  // The keyboard: arrows move without opening, Enter opens, Space ticks.
  await grid(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(grid(page).locator('[data-row="3"]')).toHaveAttribute('aria-selected', 'true');
  await expect(reading(page).getByRole('heading', { name: 'Signed contract' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(reading(page).getByRole('heading', { name: rows[3].subject, exact: true })).toBeVisible();
  await page.keyboard.press(' ');
  await expect(grid(page).locator('[data-row="3"]').getByRole('checkbox')).toBeChecked();
  await expect(page.getByText('1 ticked')).toBeVisible();

  // Another folder, and one with nothing in it.
  const projects = mailbox.folders.find((folder) => folder.name === 'Projects');
  await folders(page).getByRole('button', { name: /^Projects/ }).click();
  expect(await shownRow(page, 0)).toEqual(rowText((await mailbox.list(projects?.id ?? '', 0, 1))[0]));
  await folders(page).getByRole('button', { name: 'Drafts' }).click();
  await expect(page.getByRole('heading', { name: 'No messages' })).toBeVisible();

  expect(errors).toEqual(consoleAfterFigures(browserName));
});

const linkMessage = (subject: string, style: string, body: string[]): SampleMessage => ({
  subject,
  from: FIGURES_MESSAGE.from,
  to: FIGURES_MESSAGE.to,
  sent: '2024-03-22T08:00:00',
  html: `<html><head><style>${style}</style></head><body>\r\n${body.join('\r\n')}\r\n</body></html>`,
  attachments: [LOGO],
  labels: 'Inbox',
});

/** A row of a table that takes `height` pixels, to put things further down. */
const gap = (height: number): string => `<table><tr><td height="${height}">Nothing here</td></tr></table>`;

/** The awkward links: over several lines, a picture, out of sight above another, over another, in an area that scrolls. */
const LINKS_MESSAGE = linkMessage(
  'Links of every kind',
  [
    'a:link { color: #b00020; text-decoration: none }',
    '.cut-off { max-height: 0; overflow: hidden }',
    '.pile { position: relative; height: 70px }',
    '.big { position: absolute; left: 0; top: 0; width: 400px; height: 60px; background: #eeeeee }',
    '.small { position: absolute; left: 10px; top: 10px; z-index: 1 }',
    '.under { position: absolute; left: 0; top: 10px; white-space: nowrap }',
    '.over { position: absolute; left: 180px; top: 0; width: 220px; height: 60px; background: #eeeeee }',
    '.area { height: 90px; overflow: auto }',
    '.gone { display: none }',
    '.sub { visibility: hidden } .menu:hover .sub { visibility: visible }',
  ].join(' '),
  [
    `<p>Please read <a id="long" href="https://northwind.example/long">${'the report on the <b>third</b> quarter '.repeat(12)}</a> today.</p>`,
    '<div><a href="https://northwind.example/logo"><img src="cid:logo@northwind.example" alt="Northwind logo" width="48" height="48"> Our <span class="gone">secret</span><div>front page</div></a></div>',
    '<div class="cut-off"><a href="https://northwind.example/unseen">Nobody sees this</a></div>',
    '<div><a id="lucia" href="mailto:lucia@contoso.example">Write to Lucia</a></div>',
    '<div class="pile"><a id="small" class="small" href="https://northwind.example/small">Small</a><a id="big" class="big" href="https://northwind.example/big"></a></div>',
    '<div class="pile"><a class="under" href="https://northwind.example/under">A link whose end lies under another</a><a id="over" class="over" href="https://northwind.example/over"></a></div>',
    `<div class="area"><a id="near" href="https://northwind.example/near">Near</a>${gap(300)}<a id="deep" href="https://northwind.example/deep">Deep</a></div>`,
    '<p><a id="split" href="https://good.example&#9;.evil.example/path">Not what it seems</a></p>',
    '<div class="menu" id="menu">Hover here<div class="sub"><a id="sub" href="https://northwind.example/sub">Shown by the mouse</a></div></div>',
    '<p><a id="down" href="#notes">Go to the notes</a></p>',
    gap(2000),
    '<p><a name="notes"></a><b id="there">The notes</b></p>',
    gap(2000),
  ],
);

/** Opens one message by itself on the page for loose message files. */
async function openLoose(page: Page, message: SampleMessage): Promise<void> {
  await openTool(page, '/msg-to-pdf/');
  await chooseFiles(page, page.getByRole('button', { name: 'Choose files' }), [picked('links.eml', emlOf(message, 0))]);
  await openRow(page, 0, message.subject);
}

for (const { way, covered } of WAYS) {
  test(`a link answers wherever its words are, and the message stays where it is: ${way}`, async ({ page, requests }) => {
    const errors = watchForErrors(page);
    if (covered) await deafenMessages(page);
    await openLoose(page, LINKS_MESSAGE);
    await placeInMessage(page, '#long');
    const before = { asked: requests.length, history: await page.evaluate(() => history.length) };

    // For the keyboard and by ear. In the text a link is a link among the words around it; over it, a cover says the same.
    if (covered) {
      await expect(covers(page)).toHaveCount(11);
      await expect(covers(page).nth(0)).toHaveAccessibleName(/^the report on the third quarter the report/);
      await expect(covers(page).nth(1)).toHaveAccessibleName('Northwind logo Our front page');
      await expect(covers(page).nth(2)).toHaveAccessibleName('Write to Lucia');
      await expect(covers(page).nth(4)).toHaveAccessibleName('https://northwind.example/big');
    } else {
      await expect(page.locator('.mail-link-cover')).toHaveCount(0);
      const roles = await page.evaluate(() => {
        const doc = document.querySelector<HTMLIFrameElement>('iframe[title="Message body"]')?.contentDocument;
        return [...(doc?.querySelectorAll('a[data-href]') ?? [])].map((link) => `${link.getAttribute('role')} ${link.getAttribute('tabindex')}`);
      });
      expect(new Set(roles)).toEqual(new Set(['link 0']));
    }

    // What the message says about ":link" is seen on its links.
    const look = (): Promise<{ colour: string; line: string; height: number }> =>
      page.evaluate(() => {
        const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Message body"]');
        const link = frame?.contentDocument?.getElementById('long');
        const style = link ? frame?.contentWindow?.getComputedStyle(link) : undefined;
        return { colour: style?.color ?? '', line: style?.textDecorationLine ?? '', height: link?.getBoundingClientRect().height ?? 0 };
      });
    const wide = await look();
    expect(wide).toMatchObject({ colour: 'rgb(176, 0, 32)', line: 'none' });
    expect(wide.height).toBeGreaterThan(60);

    for (const [selector, line, address] of [
      ['#long', 'first', 'https://northwind.example/long'],
      ['img', 'first', 'https://northwind.example/logo'],
      ['#long', 'last', 'https://northwind.example/long'],
      ['#lucia', 'first', 'mailto:lucia@contoso.example'],
      ['#small', 'first', 'https://northwind.example/small'],
      ['#big', 'first', 'https://northwind.example/big'],
      ['#deep', 'first', 'https://northwind.example/deep'],
      ['#near', 'first', 'https://northwind.example/near'],
      ['#split', 'first', 'https://good.example.evil.example/path'],
    ] as const) {
      await clickInMessage(page, selector, line);
      await expectLinkTo(page, address);
    }
    const open = linkBar(page).getByRole('link', { name: 'Open in a new tab' });
    await expect(open).toHaveAttribute('href', 'https://good.example.evil.example/path');

    // Where a link hides the end of another, the one in sight answers, and a cover says so beforehand.
    const over = await placeInMessage(page, '#over');
    const hidden = { x: over.x - 95, y: over.y - 8 };
    await page.mouse.move(hidden.x, hidden.y);
    if (covered) {
      const tooltip = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('title'), hidden);
      expect(tooltip).toBe('https://northwind.example/over');
    }
    await page.mouse.click(hidden.x, hidden.y);
    await expectLinkTo(page, 'https://northwind.example/over');

    // A link that a rule of the message shows under the mouse. No cover can be put over it in time.
    if (!covered) {
      const menu = await placeInMessage(page, '#menu');
      await page.mouse.move(menu.x, menu.y);
      await clickInMessage(page, '#sub');
      await expectLinkTo(page, 'https://northwind.example/sub');
    }

    // The Tab key goes from the attachment to the first link. The focus comes back to where the bar was called from.
    await reading(page).getByTitle(`Save ${LOGO.name}`).focus();
    await page.keyboard.press('Tab');
    expect(await focusedLink(page)).toBe('https://northwind.example/long');
    await page.keyboard.press('Tab');
    expect(await focusedLink(page)).toBe('https://northwind.example/logo');
    await page.keyboard.press('Enter');
    await expectLinkTo(page, 'https://northwind.example/logo');
    await page.keyboard.press('Escape');
    await expect(linkBar(page)).toHaveCount(0);
    expect(await focusedLink(page)).toBe('https://northwind.example/logo');
    await clickInMessage(page, '#lucia');
    await expectLinkTo(page, 'mailto:lucia@contoso.example');
    await linkBar(page).getByRole('button', { name: 'Close' }).click();
    await expect(linkBar(page)).toHaveCount(0);
    expect(await focusedLink(page)).toBe('mailto:lucia@contoso.example');

    // A place in the message is gone to, and nothing is asked about it.
    const notesInSight = (): Promise<boolean> =>
      page.evaluate(() => {
        const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Message body"]');
        const notes = frame?.contentDocument?.getElementById('there')?.getBoundingClientRect();
        if (!frame || !notes) return false;
        const top = frame.getBoundingClientRect().top + notes.top;
        return top >= 0 && top + notes.height <= innerHeight;
      });
    expect(await notesInSight()).toBe(false);
    await clickInMessage(page, '#down');
    await expect.poll(notesInSight).toBe(true);
    await expect(linkBar(page)).toHaveCount(0);

    // In a narrower pane the words are elsewhere, and so is what answers for them. A bar that was open
    // meanwhile still gives the focus back to its link.
    await clickInMessage(page, '#lucia');
    await expectLinkTo(page, 'mailto:lucia@contoso.example');
    const lastCover = covered ? await covers(page).last().getAttribute('style') : null;
    await page.setViewportSize({ width: 1000, height: 800 });
    await expect.poll(async () => (await look()).height).toBeGreaterThan(wide.height);
    if (lastCover !== null) await expect(covers(page).last()).not.toHaveAttribute('style', lastCover);
    await linkBar(page).getByRole('button', { name: 'Close' }).click();
    expect(await focusedLink(page)).toBe('mailto:lucia@contoso.example');
    await expect(async () => {
      await clickInMessage(page, '#long', 'last');
      await expect(linkBar(page)).toContainText('https://northwind.example/long', { timeout: 1000 });
    }).toPass();

    // After all that the frame still holds the message: no click made it, or the page, go anywhere.
    expect(await page.evaluate(() => history.length)).toBe(before.history);
    expect(await frameFacts(page)).toMatchObject({ address: 'about:srcdoc', links: [], sources: ['blob'] });
    expect(requests.slice(before.asked)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test(`a second click on a link opens nothing, and the message does not move: ${way}`, async ({ page, requests }) => {
    const errors = watchForErrors(page);
    const tabs: Page[] = [];
    page.context().on('page', (tab) => tabs.push(tab));
    if (covered) await deafenMessages(page);
    // The lines fill the pane from side to side, so that a link lies under every place the bar can take.
    const lines = Array.from({ length: 60 }, (_, n) => `<a class="line" id="n${n}" href="https://northwind.example/${n}">Line ${n}</a>`);
    await openLoose(page, linkMessage('Many lines', '.line { display: block; padding: 10px }', lines));
    const asked = requests.length;
    const bar = linkBar(page);
    const scrolled = (): Promise<number[]> =>
      page.evaluate(() => [document.querySelector('.mail-message')?.scrollTop ?? -1, window.scrollY]);

    // The first line, where the bar once came between the two clicks and took the second.
    const top = await placeInMessage(page, '#n0');
    await page.mouse.dblclick(top.x, top.y);
    await expect(bar).toContainText('https://northwind.example/0');
    await page.mouse.click(top.x, top.y);
    await expectLinkTo(page, 'https://northwind.example/0');

    // A line far down: the bar comes to the reader, at the foot of the pane, and nothing else moves. Bringing
    // the line to the middle can leave the end of the pane under the window's edge: the foot is then the window's.
    const low = await placeInMessage(page, '#n40');
    const at = await scrolled();
    expect(at[0]).toBeGreaterThan(500);
    await page.mouse.click(low.x, low.y);
    await expectLinkTo(page, 'https://northwind.example/40');
    expect(await scrolled()).toEqual(at);
    const [barBox, paneBox] = [await bar.boundingBox(), await reading(page).boundingBox()];
    const foot = Math.min((paneBox?.y ?? 0) + (paneBox?.height ?? 0), page.viewportSize()?.height ?? 0);
    expect((barBox?.y ?? 0) + (barBox?.height ?? 0)).toBeCloseTo(foot, 0);

    // With the bar open the message still scrolls to its end, and the last line answers above the bar.
    const last = await placeInMessage(page, '#n59');
    expect(last.y).toBeLessThan((await bar.boundingBox())?.y ?? 0);
    await page.mouse.click(last.x, last.y);
    await expectLinkTo(page, 'https://northwind.example/59');
    await placeInMessage(page, '#n30');

    // A line at the foot has the bar come over it, with the way out right under the mouse. The
    // window hears each click last: it notes whether the click would have opened a tab, and lets none do so.
    const exit = await bar.getByRole('link', { name: 'Open in a new tab' }).boundingBox();
    const spot = { x: (exit?.x ?? 0) + (exit?.width ?? 0) / 2, y: (exit?.y ?? 0) + (exit?.height ?? 0) / 2 };
    await page.evaluate(() => {
      window.addEventListener('click', (event) => {
        if ((event.target as Element).closest('.mail-link a') === null) return;
        document.body.dataset.exit = event.defaultPrevented ? 'shut' : 'open';
        event.preventDefault();
      });
    });
    const body = page.locator('body');
    // Tried again if a busy machine let half a second pass between the two clicks.
    await expect(async () => {
      await bar.getByRole('button', { name: 'Close' }).click();
      await expect(bar).toHaveCount(0);
      await page.mouse.dblclick(spot.x, spot.y);
      await expect(body).toHaveAttribute('data-exit', 'shut', { timeout: 100 });
    }).toPass();
    await expect(async () => {
      await page.mouse.click(spot.x, spot.y);
      await expect(body).toHaveAttribute('data-exit', 'open', { timeout: 100 });
    }).toPass();

    // Enter held down until it repeats: the bar comes, and the key presses nothing in it.
    await bar.getByRole('button', { name: 'Close' }).click();
    await page.evaluate(() => delete document.body.dataset.exit);
    await page.keyboard.down('Enter');
    await expect(bar).toBeFocused();
    for (let repeat = 0; repeat < 5; repeat++) await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    await expect(bar).toBeFocused();
    await expect(body).not.toHaveAttribute('data-exit');

    expect(tabs).toEqual([]);
    expect(requests.slice(asked)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

/**
 * Draws the mouse from one place to another with its button down. Chromium is told by itself: while
 * a button is down, Playwright's own mouse waits there for a timer in every frame, and in a frame
 * that can run no script none ever goes off.
 */
async function drawMouse(page: Page, browserName: string, from: { x: number; y: number }, to: { x: number; y: number }): Promise<void> {
  if (browserName !== 'chromium') {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    return;
  }
  const browser = await page.context().newCDPSession(page);
  const send = async (type: 'mousePressed' | 'mouseMoved' | 'mouseReleased', x: number, y: number): Promise<void> => {
    await browser.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 });
  };
  await send('mousePressed', from.x, from.y);
  for (let step = 1; step <= 5; step++) await send('mouseMoved', from.x + ((to.x - from.x) * step) / 5, to.y);
  await send('mouseReleased', to.x, to.y);
}

test('words of a link can be selected and copied, and words selected elsewhere keep no link from answering', async ({ page, browserName }) => {
  const errors = watchForErrors(page);
  await openLoose(
    page,
    linkMessage('Words to copy', '', [
      '<p>Before <a id="words" href="https://northwind.example/words">several linked words to select</a> and after.</p>',
      '<p><a href="https://northwind.example/picture"><img src="cid:logo@northwind.example" alt="Northwind logo" width="48" height="48"></a></p>',
      '<p id="other">Other words of the message.</p>',
    ]),
  );
  const selected = (): Promise<string> =>
    page.evaluate(() => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Message body"]');
      return frame?.contentDocument?.getSelection()?.toString() ?? '';
    });

  // Drawing the mouse over words of the link selects them, and calls no bar that would take the focus from them.
  const words = await placeInMessage(page, '#words');
  await drawMouse(page, browserName, { x: words.x - 60, y: words.y }, { x: words.x + 40, y: words.y });
  const chosen = await selected();
  expect('several linked words to select').toContain(chosen);
  expect(chosen.length).toBeGreaterThan(5);
  await expect(linkBar(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+c');
  const filter = page.getByRole('searchbox', { name: 'Filter messages by sender or subject' });
  await filter.focus();
  await page.keyboard.press('ControlOrMeta+v');
  await expect(filter).toHaveValue(chosen);

  // A click on them is a click on the link again. One on a picture leaves words selected elsewhere as they are, and counts.
  await clickInMessage(page, '#words');
  await expectLinkTo(page, 'https://northwind.example/words');
  await page.keyboard.press('Escape');
  const other = await placeInMessage(page, '#other');
  await drawMouse(page, browserName, { x: other.x - 60, y: other.y }, { x: other.x - 200, y: other.y });
  expect((await selected()).length).toBeGreaterThan(5);
  await clickInMessage(page, 'img');
  await expectLinkTo(page, 'https://northwind.example/picture');
  expect(errors).toEqual([]);
});

test('a message that takes its height from its window is shown whole', async ({ page }) => {
  // Seen in much marketing mail. The frame takes its height from the message, so neither would ever say how tall it is.
  const lines = Array.from({ length: 40 }, (_, n) => `<p id="p${n}">Line ${n}</p>`);
  await openLoose(page, linkMessage('Full height', 'html, body { height: 100% !important; overflow: auto }', [...lines, '<a href="https://northwind.example/end">The end</a>']));
  await clickInMessage(page, 'a');
  await expectLinkTo(page, 'https://northwind.example/end');
  const heights = await page.evaluate(() => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Message body"]');
    const doc = frame?.contentDocument;
    return { frame: frame?.offsetHeight ?? 0, message: doc?.documentElement.scrollHeight ?? 0, lines: doc?.getElementById('p39')?.offsetTop ?? 0 };
  });
  expect(heights.frame).toBe(heights.message);
  expect(heights.frame).toBeGreaterThan(heights.lines);
});

test('the filter finds messages by sender or subject, and what it finds can be ticked at once', async ({ page }) => {
  const errors = watchForErrors(page);
  const { mailbox, inbox } = await openArchive(page);
  const all = await mailbox.list(inbox.id, 0, inbox.messageCount);

  const filter = page.getByRole('searchbox', { name: 'Filter messages by sender or subject' });
  await filter.fill('INVOICE 102');
  const found = all.filter((row) => row.subject.toLowerCase().includes('invoice 102'));
  await expect(page.locator('.mail-list-status')).toHaveText(`${found.length} of ${messages(inbox.messageCount)} match`);
  await expect(grid(page)).toHaveAttribute('aria-rowcount', String(found.length + 1));
  expect(await shownRow(page, 0)).toEqual(rowText(found[0]));
  expect(await shownRow(page, found.length - 1)).toEqual(rowText(found[found.length - 1]));

  // By sender.
  await filter.fill('priya');
  const fromPriya = all.filter((row) => row.from?.name.includes('Priya'));
  await expect(page.locator('.mail-list-status')).toHaveText(`${fromPriya.length} of ${messages(inbox.messageCount)} match`);
  expect(await shownRow(page, 0)).toEqual(rowText(fromPriya[0]));

  // What was found is ticked at once, and the export turns to the ticked messages without being told.
  const listTop = async (): Promise<number | undefined> => (await grid(page).boundingBox())?.y;
  const before = await listTop();
  const tickAll = page.getByRole('button', { name: 'Tick all', exact: true });
  const untickAll = page.getByRole('button', { name: 'Untick all' });
  const untickPlace = await untickAll.boundingBox();
  const scopes = exportPanel(page).getByRole('group', { name: 'Messages to export' });
  await expect(scopes.getByRole('button', { name: 'This folder' })).toHaveAttribute('aria-pressed', 'true');
  await tickAll.click();
  await expect(page.locator('.mail-list-status')).toContainText(`, ${fromPriya.length} ticked`);
  // The list stays where it is under the pointer that ticks.
  expect(await listTop()).toBe(before);
  await expect(scopes.getByRole('button', { name: 'Ticked' })).toHaveAttribute('aria-pressed', 'true');
  await expect(exportPanel(page).getByRole('button', { name: `Download ${fromPriya.length} messages as EML` })).toBeVisible();

  // Where nothing is listed there is nothing to tick, but what is ticked elsewhere can still be let go, by a button
  // that stands where it did.
  await filter.fill('nothing like this anywhere');
  await expect(page.getByRole('heading', { name: 'Nothing matches' })).toBeVisible();
  await expect(tickAll).toBeDisabled();
  expect(await untickAll.boundingBox()).toEqual(untickPlace);
  await filter.fill('');
  await expect(grid(page)).toHaveAttribute('aria-rowcount', String(inbox.messageCount + 1));
  await expect(tickAll).toBeEnabled();
  expect(await untickAll.boundingBox()).toEqual(untickPlace);
  await folders(page).getByRole('button', { name: 'Drafts' }).click();
  await expect(page.getByRole('heading', { name: 'No messages' })).toBeVisible();
  await expect(tickAll).toBeDisabled();
  expect(await untickAll.boundingBox()).toEqual(untickPlace);
  await folders(page).getByRole('button', { name: 'Inbox' }).click();
  await expect(grid(page)).toHaveAttribute('aria-rowcount', String(inbox.messageCount + 1));

  // The whole folder, and none: with nothing ticked the export is of the folder on screen again.
  await untickAll.click();
  await expect(scopes.getByRole('button', { name: 'This folder' })).toHaveAttribute('aria-pressed', 'true');
  await tickAll.click();
  await expect(page.locator('.mail-list-status')).toHaveText(`${messages(inbox.messageCount)}, ${inbox.messageCount} ticked`);
  await expect(grid(page).locator('[data-row="0"]').getByRole('checkbox')).toBeChecked();
  await expect(scopes.getByRole('button', { name: 'Ticked' })).toHaveAttribute('aria-pressed', 'true');
  await untickAll.click();
  await expect(grid(page).locator('[data-row="0"]').getByRole('checkbox')).not.toBeChecked();
  await expect(scopes.getByRole('button', { name: 'This folder' })).toHaveAttribute('aria-pressed', 'true');

  expect(errors).toEqual([]);
});

test('an export stops at the free limit without a licence, and takes everything with one', async ({ page }) => {
  const errors = watchForErrors(page);
  const { mailbox, inbox } = await openArchive(page);
  const side = exportPanel(page);
  const inboxPath = 'ada.osei@northwind.example/Inbox';

  // The folder on screen has more messages than an export takes free of charge.
  expect(inbox.messageCount).toBeGreaterThan(FREE_EXPORT_LIMIT);
  await expect(side.getByText(`Inbox: ${messages(inbox.messageCount)}.`)).toBeVisible();
  await expect(side.getByRole('heading', { name: `Export all ${messages(inbox.messageCount)}` })).toBeVisible();
  await expect(
    side.getByText(
      `${olmConverter.labels.unlockPrompt} This export has ${messages(inbox.messageCount)}. Without a plan an export stops at ${FREE_EXPORT_LIMIT}.`,
    ),
  ).toBeVisible();

  // The first of them go ahead: as EML files in the folder's own directory, with the index and the report.
  const first = await download(page, side.getByRole('button', { name: `Download the first ${FREE_EXPORT_LIMIT} messages` }));
  expect(first.name).toBe('Ada Osei - EML.zip');
  const firstIds = (await mailbox.list(inbox.id, 0, FREE_EXPORT_LIMIT)).map((row) => row.id);
  const expected = await engineNames(mailbox, {
    selection: { kind: 'messages', messageIds: firstIds },
    messages: 'eml',
    attachments: 'none',
    index: 'xlsx',
  });
  expect(await namesIn(first.file)).toEqual(expected);
  expect(expected.filter((name) => name.endsWith('.eml'))).toHaveLength(FREE_EXPORT_LIMIT);
  // The file is named by the visitor's clock: 14:05 UTC is 19:35 in India.
  expect(expected).toContain(`${inboxPath}/2024-03-21 1935 - ${FIGURES_MESSAGE.subject}.eml`);
  await expect(side.getByText(`It holds the first ${FREE_EXPORT_LIMIT} of ${messages(inbox.messageCount)}.`)).toBeVisible();
  await expect(side.getByText('Ada Osei - EML.zip was downloaded')).toBeVisible();

  // An exported message is a mail file that parses back to what was shown, attachments included.
  const archive = await openZip(first.file);
  const eml = await archive.blob(`${inboxPath}/2024-03-21 1935 - ${FIGURES_MESSAGE.subject}.eml`);
  const parsed = await openEmlFiles([{ name: 'exported.eml', blob: eml }]);
  const message = await parsed.message((await parsed.list(parsed.folders[0].id, 0, 1))[0].id);
  const original = await mailbox.message(firstIds[0]);
  expect(message).toMatchObject({ subject: original.subject, from: original.from, to: original.to, cc: original.cc });
  // The body is the archive's own, but for the charset it names: the exporter writes the file as UTF-8 and says so.
  expect(message.html).toBe(original.html?.replace('charset="iso-2022-jp"', 'charset="utf-8"'));
  expect(message.date?.getTime()).toBe(original.date?.getTime());
  expect(message.attachments.map((attachment) => attachment.fileName)).toEqual([LOGO.name, FIGURES.name]);
  expect(await bytesOf(await parsed.attachment(message.id, message.attachments[1].id))).toEqual(FIGURES.data);
  const report = new TextDecoder().decode(await archive.read('Export report.txt'));
  expect(report).toContain(`Exported: ${FREE_EXPORT_LIMIT} messages`);
  expect(report).toContain('Not exported: nothing.');

  // The ZIP downloads again from the notice the export ends with.
  const again = await download(page, side.getByRole('button', { name: 'Download again' }));
  expect(await namesIn(again.file)).toEqual(expected);

  // A few ticked messages are within the limit and need no licence: ticking them is all it takes.
  await grid(page).locator('[data-row="1"]').getByRole('checkbox').check();
  await grid(page).locator('[data-row="2"]').getByRole('checkbox').check();
  await side.getByRole('switch', { name: 'Include a spreadsheet listing every message' }).uncheck();
  const ticked = await download(page, side.getByRole('button', { name: 'Download 2 messages as EML' }));
  expect(await namesIn(ticked.file)).toEqual([
    'Export report.txt',
    `${inboxPath}/2024-03-19 2215 - Signed contract.eml`,
    `${inboxPath}/2024-03-20 1500 - ${LUNCH_MESSAGE.subject}.eml`,
  ]);

  // With the key of a plan the limit is gone, without the archive being opened again.
  await side.getByRole('button', { name: 'Whole mailbox' }).click();
  await expect(side.getByRole('heading', { name: `Export all ${messages(mailbox.messageCount)}` })).toBeVisible();
  await enterLicence(page, await mintTestLicence(['all'], 'month'));
  await expect(side.getByRole('heading', { name: /^Export all/ })).toHaveCount(0);

  // The whole mailbox as one mbox file for each folder.
  await side.getByRole('combobox', { name: 'Format' }).selectOption({ label: 'MBOX files' });
  const whole = await download(page, side.getByRole('button', { name: `Download ${messages(mailbox.messageCount)} as MBOX` }));
  expect(whole.name).toBe('Ada Osei - MBOX.zip');
  expect(await namesIn(whole.file)).toEqual(
    await engineNames(mailbox, { selection: { kind: 'all' }, messages: 'mbox', attachments: 'none', index: 'none' }),
  );
  await expect(side.getByText(`It holds ${messages(mailbox.messageCount)}.`)).toBeVisible();

  // This folder as PDFs, with the attachments beside them and the index.
  await side.getByRole('button', { name: 'This folder' }).click();
  await side.getByRole('combobox', { name: 'Format' }).selectOption({ label: 'PDF files' });
  await expect(side.getByText('text in other scripts is kept in EML and MBOX exports')).toBeVisible();
  await expect(side.getByRole('switch', { name: 'Save attachments beside each PDF' })).toBeChecked();
  await side.getByRole('switch', { name: 'Include a spreadsheet listing every message' }).check();
  const pdfs = await download(page, side.getByRole('button', { name: `Download ${messages(inbox.messageCount)} as PDF` }));
  expect(pdfs.name).toBe('Ada Osei - PDF.zip');
  const pdfNames = await namesIn(pdfs.file);
  expect(pdfNames.filter((name) => name.endsWith('.pdf') && !name.includes('Contract'))).toHaveLength(inbox.messageCount);
  const stem = `${inboxPath}/2024-03-21 1935 - ${FIGURES_MESSAGE.subject}`;
  expect(pdfNames).toEqual(
    expect.arrayContaining(['Export report.txt', 'Index.xlsx', `${stem}.pdf`, `${stem} - ${FIGURES.name}`, `${stem} - ${LOGO.name}`]),
  );
  const pdfArchive = await openZip(pdfs.file);
  const pdf = await pdfArchive.read(`${stem}.pdf`);
  expect(new TextDecoder('latin1').decode(pdf.subarray(0, 5))).toBe('%PDF-');
  expect(await bytesOf(await pdfArchive.blob(`${stem} - ${FIGURES.name}`))).toEqual(FIGURES.data);
  if (hasPdfToText) {
    const text = await pdfText(pdf);
    expect(text).toContain(FIGURES_MESSAGE.subject);
    expect(text).toContain('The figures for the third quarter are attached.');
    expect(text).toContain('Lucia Fernandez');
  } else {
    test.info().annotations.push({
      type: 'not checked',
      description: 'pdftotext is not installed, so the text of the PDF was not read back',
    });
  }

  // Only the spreadsheet, and only the attachments.
  await side.getByRole('combobox', { name: 'Format' }).selectOption({ label: 'Spreadsheet only' });
  const listed = await download(page, side.getByRole('button', { name: `Download a list of ${messages(inbox.messageCount)}` }));
  expect(await namesIn(listed.file)).toEqual(['Export report.txt', 'Index.xlsx']);
  await expect(side.getByText(`It lists ${messages(inbox.messageCount)}.`)).toBeVisible();
  await side.getByRole('combobox', { name: 'Format' }).selectOption({ label: 'Attachments only' });
  await side.getByRole('switch', { name: 'Include a spreadsheet listing every message' }).uncheck();
  const files = await download(page, side.getByRole('button', { name: `Download the attachments of ${messages(inbox.messageCount)}` }));
  expect(await namesIn(files.file)).toEqual(
    await engineNames(mailbox, {
      selection: { kind: 'folders', folderIds: [inbox.id] },
      messages: 'none',
      attachments: 'beside',
      index: 'none',
    }),
  );
  expect((await namesIn(files.file)).filter((name) => name.endsWith(CONTRACT.name))).toHaveLength(1);

  expect(errors).toEqual([]);
});

test('an export under way can be cancelled, and the mailbox stays open', async ({ page }) => {
  const errors = watchForErrors(page);
  const archive = await manyMessagesOlm(3000);
  await openTool(page, '/olm-converter/');
  await chooseFiles(page, page.getByRole('button', { name: 'Choose a file' }), [picked('Long.olm', await bytesOf(archive))]);
  const side = exportPanel(page);
  await enterLicence(page, await mintTestLicence(['all'], 'month'));
  await side.getByRole('combobox', { name: 'Format' }).selectOption({ label: 'PDF files' });
  let downloads = 0;
  page.on('download', () => downloads++);

  // Three thousand PDFs take a few seconds: long enough to see the count move and to stop it.
  const whole = side.getByRole('button', { name: 'Download 3,000 messages as PDF' });
  await whole.click();
  await expect(side.getByText(/^[\d,]+ of 3,000 messages$/)).toBeVisible();
  await side.getByRole('button', { name: 'Cancel' }).click();
  await expect(whole).toBeVisible();
  await expect(whole).toBeFocused();

  // The worker has let go of the export and still holds the mailbox: a message opens, and a small export runs at once.
  await openRow(page, 5, 'Invoice 1006');
  await grid(page).locator('[data-row="5"]').getByRole('checkbox').check();
  const one = await download(page, side.getByRole('button', { name: 'Download 1 message as PDF' }));
  expect((await namesIn(one.file)).filter((name) => name.endsWith('.pdf'))).toHaveLength(1);
  expect(downloads).toBe(1);
  expect(errors).toEqual([]);
});

test('a Google Takeout mbox opens under its labels, and exports each message once', async ({ page, requests, browserName }) => {
  const errors = watchForErrors(page);
  const text = sampleMbox();
  const mailbox = await openMbox(new File([Buffer.from(text, 'latin1')], 'All mail Including Spam and Trash.mbox'));
  expect(mailbox.messageCount).toBe(MBOX_MESSAGES.length);

  await openTool(page, '/mbox-viewer/');
  await chooseFiles(page, page.getByRole('button', { name: 'Choose files' }), [picked('All mail Including Spam and Trash.mbox', text)]);

  // The bar counts each message once, though a message stands under every label it has.
  const workspace = page.getByRole('region', { name: 'All mail Including Spam and Trash.mbox' });
  await expect(workspace.getByText(`${formatBytes(text.length)}, ${messages(mailbox.messageCount)}`)).toBeVisible();
  expect(mailbox.folders.reduce((sum, folder) => sum + folder.messageCount, 0)).toBeGreaterThan(mailbox.messageCount);
  await expect(folders(page).getByRole('button')).toHaveText(mailbox.folders.map(folderText));

  // The inbox label, and the message with a picture of its own and one on the internet.
  const inbox = mailbox.folders[0];
  expect(inbox.name).toBe('Inbox');
  const rows = await mailbox.list(inbox.id, 0, inbox.messageCount);
  for (const [index, row] of rows.entries()) expect(await shownRow(page, index)).toEqual(rowText(row));
  await openRow(page, 0, FIGURES_MESSAGE.subject);
  expect(await shownFields(page)).toEqual(expectedFields(await mailbox.message(rows[0].id)));
  await expectLogo(page);
  expect(await frameFacts(page)).toMatchObject({ logoWidth: 48, sources: ['blob', null], forbidden: 0 });
  await expect(reading(page).getByText('Images from the internet are not loaded.')).toBeVisible();
  expect(requests.filter((url) => url.includes(TRACKER))).toEqual([]);

  // Another label, with its own messages.
  const invoices = mailbox.folders.find((folder) => folder.name === 'Invoices');
  await folders(page).getByRole('button', { name: /^Invoices/ }).click();
  expect(await shownRow(page, 0)).toEqual(rowText((await mailbox.list(invoices?.id ?? '', 0, 1))[0]));

  // The whole mailbox: every message once, as the file it was before it went into the mbox.
  const side = exportPanel(page);
  await side.getByRole('button', { name: 'Whole mailbox' }).click();
  await side.getByRole('switch', { name: 'Include a spreadsheet listing every message' }).uncheck();
  const whole = await download(page, side.getByRole('button', { name: `Download ${messages(mailbox.messageCount)} as EML` }));
  expect(whole.name).toBe('All mail Including Spam and Trash - EML.zip');
  const names = await namesIn(whole.file);
  expect(names).toEqual(await engineNames(mailbox, { selection: { kind: 'all' }, messages: 'eml', attachments: 'none', index: 'none' }));
  expect(names.filter((name) => name.endsWith('.eml'))).toHaveLength(mailbox.messageCount);
  const archive = await openZip(whole.file);
  const exported = await archive.read(`Inbox/2024-03-21 1935 - ${FIGURES_MESSAGE.subject}.eml`);
  expect(exported).toEqual(await bytesOf((await mailbox.source(rows[0].id)) ?? new Blob()));
  // That is the message as it was sent, under the two headers Google adds to every exported message.
  const exportedText = new TextDecoder('latin1').decode(exported);
  expect(exportedText.startsWith(`X-GM-THRID: 1700000000000000000\r\nX-Gmail-Labels: ${FIGURES_MESSAGE.labels}\r\nFrom: `)).toBe(true);
  expect(exportedText).toContain(emlOf(FIGURES_MESSAGE, 0).trimEnd());
  await expect(side.getByText(`It holds ${messages(mailbox.messageCount)}.`)).toBeVisible();

  // Two files at once stand side by side, each under its own name; a third that is no mailbox is named.
  await chooseFiles(page, page.getByRole('button', { name: 'Open other files' }), [
    picked('work.mbox', text),
    picked('plain.mbox', `From jan@contoso.example Wed Mar 20 09:30:00 2024\r\n${emlOf(LUNCH_MESSAGE, 9)}\r\n`),
    picked('notes.mbox', 'not a mailbox'),
  ]);
  await expect(page.getByRole('region', { name: '2 files' }).getByText(messages(mailbox.messageCount + 1))).toBeVisible();
  await expect(folders(page).getByRole('button', { name: /^plain/ })).toHaveText('plain1 messages');
  await expect(folders(page).getByRole('button', { name: 'work', exact: true })).toBeVisible();
  await expect(page.getByText('1 file was left out')).toBeVisible();
  await expect(page.getByText('notes.mbox: not an mbox file')).toBeVisible();

  expect(errors).toEqual(consoleAfterFigures(browserName));
});

test('the page for turning an mbox into PDFs starts on PDF, and gives one for each message', async ({ page }) => {
  const errors = watchForErrors(page);
  const text = sampleMbox();
  const mailbox = await openMbox(new File([Buffer.from(text, 'latin1')], 'Backup.mbox'));

  await openTool(page, '/mbox-to-pdf/');
  await chooseFiles(page, page.getByRole('button', { name: 'Choose files' }), [picked('Backup.mbox', text)]);
  const side = exportPanel(page);
  await expect(side.getByRole('combobox', { name: 'Format' })).toHaveValue('pdf');
  await side.getByRole('button', { name: 'Whole mailbox' }).click();
  const pdfs = await download(page, side.getByRole('button', { name: `Download ${messages(mailbox.messageCount)} as PDF` }));
  expect(pdfs.name).toBe('Backup - PDF.zip');
  const names = await namesIn(pdfs.file);
  // An attachment is saved after the name of its message, and can be a PDF itself.
  const ofMessages = names.filter((name) => name.endsWith('.pdf') && !name.endsWith(` - ${CONTRACT.name}`));
  expect(ofMessages).toHaveLength(mailbox.messageCount);
  expect(ofMessages).toContain(`Inbox/2024-03-21 1935 - ${FIGURES_MESSAGE.subject}.pdf`);
  expect(names).toEqual(expect.arrayContaining(['Export report.txt', 'Index.xlsx']));

  expect(errors).toEqual([]);
});

test('loose message files open as one list and convert to PDF', async ({ page, requests, browserName }) => {
  const errors = watchForErrors(page);
  const emls = sampleEmls();
  const mailbox = await openEmlFiles(emls.map(({ name, text }) => ({ name, blob: new Blob([Buffer.from(text, 'latin1')]) })));

  await openTool(page, '/msg-to-pdf/');
  await chooseFiles(page, page.getByRole('button', { name: 'Choose files' }), [
    ...emls.map(({ name, text }) => picked(name, text)),
    picked('notes.docx', 'a document, not mail'),
    picked('broken.eml', '\u0000\u0001\u0002 nothing like mail'),
  ]);

  // One list, no folders; what was not mail is named with its reason.
  const workspace = page.getByRole('region', { name: '3 files' });
  await expect(workspace.getByText(messages(3)).first()).toBeVisible();
  await expect(folders(page)).toHaveCount(0);
  await expect(page.getByText('2 files were left out')).toBeVisible();
  await expect(page.getByText('notes.docx: not an email message file')).toBeVisible();
  await expect(page.getByText('broken.eml: not an email message file')).toBeVisible();
  // Picked files come sorted by name, as a file manager lists them.
  const order = ['contract.eml', 'figures.eml', 'lunch.eml'].map((name) => emls.findIndex((file) => file.name === name));
  const rows = await mailbox.list(mailbox.folders[0].id, 0, 3);
  for (const [index, source] of order.entries()) expect(await shownRow(page, index)).toEqual(rowText(rows[source]));

  await openRow(page, 1, FIGURES_MESSAGE.subject);
  expect(await shownFields(page)).toEqual(expectedFields(await mailbox.message(rows[order[1]].id)));
  await expectLogo(page);
  expect(requests.filter((url) => url.includes(TRACKER))).toEqual([]);

  // This page is for PDFs: that is the format it starts on, and all messages are what it takes.
  const side = exportPanel(page);
  await expect(side.getByRole('combobox', { name: 'Format' })).toHaveValue('pdf');
  await expect(side.getByRole('group', { name: 'Messages to export' }).getByRole('button')).toHaveText(['Ticked', 'All messages']);
  const pdfs = await download(page, side.getByRole('button', { name: 'Download 3 messages as PDF' }));
  expect(pdfs.name).toBe('3 files - PDF.zip');
  const names = await namesIn(pdfs.file);
  expect(names.filter((name) => name.endsWith('.pdf') && !name.includes('Contract'))).toHaveLength(3);
  expect(names).toEqual(expect.arrayContaining(['Export report.txt', 'Index.xlsx']));
  expect(names.filter((name) => name.endsWith(` - ${CONTRACT.name}`))).toHaveLength(1);
  if (hasPdfToText) {
    const archive = await openZip(pdfs.file);
    const lunch = names.find((name) => name.endsWith(`${LUNCH_MESSAGE.subject}.pdf`)) ?? '';
    expect(await pdfText(await archive.read(lunch))).toContain('Are you free for lunch on Friday?');
  }
  await expect(side.getByText('It holds 3 messages.')).toBeVisible();

  expect(errors).toEqual(consoleAfterFigures(browserName));
});

/** Real .msg files from the corpus on the build server, smallest first. */
function corpusMessages(limit: number): { name: string; path: string }[] {
  if (!existsSync(MSG_CORPUS)) return [];
  return readdirSync(MSG_CORPUS, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.toLowerCase().endsWith('.msg'))
    .map((name) => ({ name: name.slice(name.lastIndexOf('/') + 1), path: join(MSG_CORPUS, name) }))
    .sort((a, b) => statSync(a.path).size - statSync(b.path).size)
    .slice(0, limit);
}

test('Outlook .msg files open and convert to PDF', async ({ page }) => {
  // Nothing committed is a real Outlook message; the files come from the corpus kept on the build server.
  const readable: { name: string; bytes: Uint8Array<ArrayBuffer> }[] = [];
  for (const { name, path } of corpusMessages(12)) {
    const bytes = new Uint8Array(await readFile(path));
    const opens = await openMsgFiles([{ name, blob: new Blob([bytes]) }])
      .then((single) => single.message('0'))
      .then(
        () => true,
        () => false,
      );
    if (opens && !readable.some((file) => file.name === name)) readable.push({ name, bytes });
    if (readable.length === 3) break;
  }
  test.skip(readable.length === 0, `No readable .msg file under ${MSG_CORPUS}: the corpus is only on the build server`);

  const errors = watchForErrors(page);
  const collator = new Intl.Collator(undefined, { numeric: true });
  readable.sort((a, b) => collator.compare(a.name, b.name));
  const mailbox = await openMsgFiles(readable.map(({ name, bytes }) => ({ name, blob: new Blob([bytes]) })));
  const rows = await mailbox.list(mailbox.folders[0].id, 0, readable.length);

  await openTool(page, '/msg-to-pdf/');
  await chooseFiles(
    page,
    page.getByRole('button', { name: 'Choose files' }),
    readable.map(({ name, bytes }) => picked(name, bytes)),
  );
  await expect(page.locator('[data-tool-hero]')).toHaveAttribute('data-state', 'working');
  await expect(page.locator('.mail-list-status')).toHaveText(messages(readable.length));
  for (const [index, row] of rows.entries()) expect(await shownRow(page, index)).toEqual(rowText(row));

  const first = await mailbox.message(rows[0].id);
  await grid(page).locator('[data-row="0"] .mail-row-subject').click();
  await expect(reading(page).getByRole('heading', { level: 3 })).toHaveText(first.subject || '(no subject)');
  expect(await shownFields(page)).toEqual(expectedFields(first));

  const side = exportPanel(page);
  await side.getByRole('switch', { name: 'Include a spreadsheet listing every message' }).uncheck();
  await side.getByRole('switch', { name: 'Save attachments beside each PDF' }).uncheck();
  const pdfs = await download(page, side.getByRole('button', { name: `Download ${messages(readable.length)} as PDF` }));
  const names = await namesIn(pdfs.file);
  expect(names.filter((name) => name.endsWith('.pdf'))).toHaveLength(readable.length);
  expect(names).toHaveLength(readable.length + 1);

  expect(errors).toEqual([]);
});

test('the whole job runs with the network switched off', async ({ page, context, browserName }) => {
  const errors = watchForErrors(page);
  const archive = await sampleOlm();
  const mailbox = await openOlm(archive);

  // Nothing may even be asked for once the connection is off, whether or not the job could do without it.
  const asked: string[] = [];
  page.on('requestfailed', (request) => {
    if (!request.url().startsWith('blob:')) asked.push(request.url());
  });

  // As the site tells a visitor to check it: load the page, wait until it has finished loading, go offline, do the job.
  // The last thing the page fetches is the PDF writer, which the worker asks for once it has the fonts.
  // On a busy machine the worker can take a moment to start, with nothing on the network meanwhile,
  // so the network going quiet is not waited for alone.
  const lastFetch = page.waitForResponse((response) => /\/message-pdf[^/]*\.js$/.test(new URL(response.url()).pathname));
  await openTool(page, '/olm-converter/');
  expect((await lastFetch).ok()).toBe(true);
  await context.setOffline(true);

  await chooseFiles(page, page.getByRole('button', { name: 'Choose a file' }), [picked('Ada Osei.olm', await bytesOf(archive))]);
  await openRow(page, 0, FIGURES_MESSAGE.subject);
  await expectLogo(page);

  // PDFs need the fonts and the PDF writer, which were fetched while the page loaded.
  const side = exportPanel(page);
  await grid(page).locator('[data-row="0"]').getByRole('checkbox').check();
  await grid(page).locator('[data-row="1"]').getByRole('checkbox').check();
  await side.getByRole('combobox', { name: 'Format' }).selectOption({ label: 'PDF files' });
  const pdfs = await download(page, side.getByRole('button', { name: 'Download 2 messages as PDF' }));
  const names = await namesIn(pdfs.file);
  expect(names.filter((name) => name.endsWith('.pdf'))).toHaveLength(2);
  if (hasPdfToText) {
    const lunch = names.find((name) => name.endsWith(`${LUNCH_MESSAGE.subject}.pdf`)) ?? '';
    expect(await pdfText(await (await openZip(pdfs.file)).read(lunch))).toContain('Are you free for lunch on Friday?');
  }

  // Another file opens in the same worker: nothing is fetched for it either.
  await chooseFiles(page, page.getByRole('button', { name: 'Open another file' }), [picked('Copy.olm', await bytesOf(archive))]);
  await expect(page.getByRole('region', { name: 'Copy.olm' }).getByText(messages(mailbox.messageCount))).toBeVisible();
  await openRow(page, 1, LUNCH_MESSAGE.subject);

  expect(asked).toEqual([]);
  expect(errors).toEqual(consoleAfterFigures(browserName));
});

test('a file that is not mail is turned down with the reason, and the next one still opens', async ({ page }) => {
  const errors = watchForErrors(page);
  await openTool(page, '/olm-converter/');
  await chooseFiles(page, page.getByRole('button', { name: 'Choose a file' }), [picked('backup.pst', 'not an archive at all')]);
  const notice = page.getByRole('alert');
  await expect(notice).toContainText('backup.pst is an Outlook for Windows data file.');
  await expect(notice).toContainText('It does not read .pst or .ost files.');
  await expect(page.locator('[data-tool-hero]')).not.toHaveAttribute('data-state', 'working');

  await chooseFiles(page, page.getByRole('button', { name: 'Choose a file' }), [picked('Ada Osei.olm', await bytesOf(await sampleOlm()))]);
  await expect(page.getByRole('region', { name: 'Ada Osei.olm' })).toBeVisible();
  await expect(notice).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('between a phone and a wide window the message keeps the width to be read in', async ({ page }) => {
  const errors = watchForErrors(page);
  const { mailbox, inbox } = await openArchive(page);
  await openRow(page, 1, LUNCH_MESSAGE.subject);
  const pick = page.getByRole('combobox', { name: 'Folder', exact: true });

  // Either side of the widths at which the folders fold away and the export comes beside the mail.
  for (const { width, folded } of [
    { width: 704, folded: true },
    { width: 991, folded: true },
    { width: 992, folded: true },
    { width: 1024, folded: true },
    { width: 1247, folded: true },
    { width: 1248, folded: false },
    { width: 1440, folded: false },
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await expect(folders(page)).toBeVisible({ visible: !folded });
    await expect(pick).toBeVisible({ visible: folded });
    expect((await reading(page).boundingBox())?.width, `the message in a window ${width} wide`).toBeGreaterThanOrEqual(288);
    // The list that gives way to it still fits its box, and so do the panes.
    const cut = await page.evaluate(() =>
      ['.mail-panes', '.mail-list-grid .grid'].filter((part) => {
        const element = document.querySelector(part);
        return element === null || element.scrollWidth > element.clientWidth;
      }),
    );
    expect(cut, `wider than their boxes in a window ${width} wide`).toEqual([]);
  }

  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(pick).toHaveValue(inbox.id);
  const projects = mailbox.folders.find((folder) => folder.name === 'Projects');
  await pick.selectOption(projects?.id ?? '');
  expect(await shownRow(page, 0)).toEqual(rowText((await mailbox.list(projects?.id ?? '', 0, 1))[0]));

  expect(errors).toEqual([]);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('folders are a drop-down, a message takes the place of the list, and nothing runs off the side', async ({ page, browserName }) => {
    const errors = watchForErrors(page);
    const { mailbox, inbox } = await openArchive(page);
    const fits = (): Promise<boolean> =>
      page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);

    await expect(folders(page)).toBeHidden();
    const pick = page.getByRole('combobox', { name: 'Folder', exact: true });
    await expect(pick).toHaveValue(inbox.id);
    expect(await shownRow(page, 0)).toEqual(rowText((await mailbox.list(inbox.id, 0, 1))[0]));
    expect(await fits()).toBe(true);

    // A wide message is drawn smaller to fit, the list gives way to it, and there is a way back.
    await openRow(page, 0, FIGURES_MESSAGE.subject);
    await expect(grid(page)).toBeHidden();
    await expectLogo(page);
    const box = await page.locator('.mail-frame-box').boundingBox();
    const frame = await page.locator('iframe[title="Message body"]').boundingBox();
    expect(frame?.width ?? Infinity).toBeLessThanOrEqual((box?.width ?? 0) + 1);
    expect(await fits()).toBe(true);
    // Its links answer where they are drawn, not where they would be at full size.
    const { x, y } = await placeInMessage(page, 'a');
    const scrolled = await page.evaluate(() => window.scrollY);
    await page.mouse.click(x, y);
    await expectLinkTo(page, REPORT_LINK);
    await expect(linkBar(page)).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    await page.getByRole('button', { name: 'Back to the list' }).click();
    await expect(grid(page)).toBeVisible();
    await expect(grid(page)).toBeFocused();

    const projects = mailbox.folders.find((folder) => folder.name === 'Projects');
    await pick.selectOption(projects?.id ?? '');
    expect(await shownRow(page, 0)).toEqual(rowText((await mailbox.list(projects?.id ?? '', 0, 1))[0]));
    await expect(exportPanel(page).getByRole('button', { name: 'Download 3 messages as EML' })).toBeVisible();
    expect(await fits()).toBe(true);
    expect(errors).toEqual(consoleAfterFigures(browserName));
  });

  test('on the smallest phone the list stays put while it is filtered, and what was downloaded is said in view', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    const { inbox } = await openArchive(page);
    const side = exportPanel(page);
    const notice = side.locator('.side-outcome .notice');
    const listTop = (): Promise<number> => grid(page).evaluate((list) => Math.round(list.getBoundingClientRect().top + window.scrollY));

    // An export of more than is free: the panel with the plans takes the focus, and the page does not follow it.
    await download(page, side.getByRole('button', { name: `Download the first ${FREE_EXPORT_LIMIT} messages` }));
    await expect(notice).toBeInViewport({ ratio: 1 });
    await expect(side.getByRole('group', { name: `Export all ${messages(inbox.messageCount)}` }).locator(':focus')).toHaveCount(1);
    await expect(notice).toBeInViewport({ ratio: 1 });

    const before = await listTop();
    await page.getByRole('searchbox', { name: 'Filter messages by sender or subject' }).fill('invoice');
    await expect(page.locator('.mail-list-status')).toContainText('match');
    await page.getByRole('button', { name: 'Tick all', exact: true }).click();
    await expect(page.locator('.mail-list-status')).toContainText('ticked');
    expect(await listTop()).toBe(before);

    // An export that is free whole: its button rides at the foot of the window, and the notice stops above it.
    await page.getByRole('button', { name: 'Untick all' }).click();
    await grid(page).locator('[data-row="0"]').getByRole('checkbox').click();
    await download(page, side.getByRole('button', { name: 'Download 1 message as EML' }));
    await expect(notice).toBeInViewport({ ratio: 1 });
    const [said, foot] = [await notice.boundingBox(), await side.locator('.side-actions').boundingBox()];
    expect((said?.y ?? Infinity) + (said?.height ?? 0)).toBeLessThanOrEqual(foot?.y ?? 0);
  });
});

/*
 * The filter over the list keeps words of its own until a moment after the last key, and the store can empty it.
 * What is typed stays in the field all the same: as the list appears, and as the search it started begins.
 */

const FILTER = 'input[aria-label="Filter messages by sender or subject"]';
const listStatusLine = (page: Page): Locator => page.locator('.mail-list-status');
/** A search of the sample is done at once, or it was never started. */
const SEARCHED = { timeout: 10_000 * patience };

/**
 * Types into the filter from inside the page as soon as the list is there: as it is drawn when `after` is null, and
 * that many milliseconds later otherwise. A test is not that quick from outside.
 */
async function typeAsListAppears(page: Page, words: string, after: number | null): Promise<void> {
  await page.evaluate(
    ({ selector, words, after }) => {
      new MutationObserver((_, watching) => {
        const field = document.querySelector<HTMLInputElement>(selector);
        if (field === null) return;
        watching.disconnect();
        const type = (): void => {
          field.value = words;
          field.dispatchEvent(new Event('input', { bubbles: true }));
        };
        if (after === null) type();
        else setTimeout(type, after);
      }).observe(document, { subtree: true, childList: true });
    },
    { selector: FILTER, words, after },
  );
}

for (const after of [null, 0, 5, 15, 30]) {
  const when = after === null ? 'as the list is drawn' : `${after} ms after the list is drawn`;
  test(`words typed into the filter ${when} stay, and are searched for`, async ({ page }) => {
    await openTool(page, '/olm-converter/');
    await typeAsListAppears(page, 'Price', after);
    await page.getByRole('button', { name: /^Try (a )?sample/ }).click();
    await expect(listStatusLine(page)).toHaveText('1 of 7 messages matches', SEARCHED);
    await expect(page.getByRole('searchbox')).toHaveValue('Price');
  });
}

test('words typed into the filter as its search begins stay, and are searched for', async ({ page }) => {
  await openTool(page, '/olm-converter/');
  await page.getByRole('button', { name: /^Try (a )?sample/ }).click();
  await expect(listStatusLine(page)).toHaveText('7 messages');
  await page.evaluate((selector) => {
    const field = document.querySelector<HTMLInputElement>(selector)!;
    const type = (words: string): void => {
      field.value = words;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    // The first change beside the field from here on is the search for the first words beginning.
    new MutationObserver((_, watching) => {
      watching.disconnect();
      type('Price of tea');
    }).observe(field.closest('.mail-list-tools')!, { subtree: true, childList: true, characterData: true });
    type('Pri');
  }, FILTER);
  await expect(listStatusLine(page)).toHaveText('0 of 7 messages match', SEARCHED);
  await expect(page.getByRole('searchbox')).toHaveValue('Price of tea');
});
