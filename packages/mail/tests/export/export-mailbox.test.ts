import { describe, expect, it } from 'vitest';
import {
  MailExportError,
  exportMailbox,
  messageToEml,
  messageToPdf,
  messagesToMbox,
  type ExportProgress,
  type ExportRequest,
} from '../../src/export/index';
import { FakeMailbox, type FakeFolder } from './support/fake-mailbox';
import { bytesOf, font, hasFonts, hasPdfTools, hasPython, inspectPdf, noise, readCsv, readXlsx, unzip, utf8 } from './support/oracles';

const decoder = new TextDecoder();
const EML: ExportRequest = { selection: { kind: 'all' }, messages: 'eml', attachments: 'none', index: 'none' };
const REPORT = 'Export report.txt';

function day(dayOfMarch: number, hour: number, minute: number): Date {
  return new Date(Date.UTC(2024, 2, dayOfMarch, hour, minute, 30));
}

function sampleFolders(): FakeFolder[] {
  return [
    {
      id: 'inbox',
      name: 'Inbox',
      messages: [
        { subject: 'First', date: day(21, 14, 5), text: 'one\n' },
        { subject: 'Second', date: day(22, 9, 0), text: null, html: '<p>two</p>' },
      ],
    },
    {
      id: 'projects',
      name: 'Projects',
      parent: 'inbox',
      messages: [
        {
          subject: 'Budget',
          date: day(23, 18, 45),
          attachments: [
            { fileName: 'budget.xlsx', data: noise(3000, 1) },
            { fileName: 'notes.txt', contentType: 'text/plain', data: utf8('notes\n') },
          ],
        },
      ],
    },
    { id: 'sent', name: 'Sent Items', messages: [{ subject: 'Reply', date: day(24, 7, 30) }] },
    { id: 'empty', name: 'Empty', messages: [] },
  ];
}

/** The date a ZIP entry shows, which is in the local time of whoever wrote it, to the two seconds ZIP keeps. */
function zipTime(date: Date): number[] {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds() & ~1];
}

async function failureOf(run: Promise<unknown>): Promise<MailExportError> {
  const failure = await run.catch((error: unknown) => error);
  expect(failure).toBeInstanceOf(MailExportError);
  return failure as MailExportError;
}

describe.skipIf(!hasPython)('exportMailbox', () => {
  it('writes one .eml per message into directories named after the folders, with an index and a report', async () => {
    const mailbox = new FakeMailbox(sampleFolders());
    const zip = await unzip(await exportMailbox(mailbox, { ...EML, index: 'xlsx' }));

    expect(zip.files.map((file) => file.name)).toEqual([
      'Inbox/2024-03-21 1405 - First.eml',
      'Inbox/2024-03-22 0900 - Second.eml',
      'Inbox/Projects/2024-03-23 1845 - Budget.eml',
      'Sent Items/2024-03-24 0730 - Reply.eml',
      'Index.xlsx',
      REPORT,
    ]);
    for (const [index, id] of mailbox.ids.entries()) {
      expect(zip.read(zip.files[index].name)).toEqual(await bytesOf(await messageToEml(mailbox, id)));
      expect(zip.files[index].compressed).toBe(false);
    }
    expect(zip.files.slice(0, 4).map((file) => file.modified)).toEqual(
      [day(21, 14, 5), day(22, 9, 0), day(23, 18, 45), day(24, 7, 30)].map(zipTime),
    );

    const sheet = await readXlsx(zip.read('Index.xlsx'));
    expect(sheet.rows[0].map((cell) => cell.value)).toEqual([
      'Folder', 'Date (UTC)', 'From name', 'From address', 'To', 'Cc', 'Bcc', 'Subject', 'Attachments', 'Attachment names', 'Message ID', 'File',
    ]);
    expect(sheet.rows.slice(1).map((row) => [row[0].value, row[1].value, row[7].value, row[8].value, row[9].value, row[11].value])).toEqual([
      ['Inbox', '2024-03-21T14:05:30', 'First', 0, null, 'Inbox/2024-03-21 1405 - First.eml'],
      ['Inbox', '2024-03-22T09:00:30', 'Second', 0, null, 'Inbox/2024-03-22 0900 - Second.eml'],
      ['Inbox/Projects', '2024-03-23T18:45:30', 'Budget', 2, 'budget.xlsx; notes.txt', 'Inbox/Projects/2024-03-23 1845 - Budget.eml'],
      ['Sent Items', '2024-03-24T07:30:30', 'Reply', 0, null, 'Sent Items/2024-03-24 0730 - Reply.eml'],
    ]);

    const report = decoder.decode(zip.read(REPORT));
    expect(report).toContain('Source: Outlook for Mac archive (.olm)\r\n');
    expect(report).toContain('Messages: one .eml file per message\r\n');
    expect(report).toContain('Index: Index.xlsx\r\n');
    expect(report).toContain('Exported: 4 messages\r\n');
    expect(report).toContain('Not exported: nothing. Every selected message is in this export.\r\n');
    expect(report).toContain('Folders\r\n  Inbox: 2\r\n  Inbox/Projects: 1\r\n  Sent Items: 1\r\n  Empty: 0\r\n');
  });

  it('writes one .mbox per folder that holds messages', async () => {
    const mailbox = new FakeMailbox(sampleFolders());
    const zip = await unzip(await exportMailbox(mailbox, { ...EML, messages: 'mbox', index: 'csv' }));

    expect(zip.files.map((file) => file.name)).toEqual(['Inbox.mbox', 'Inbox/Projects.mbox', 'Sent Items.mbox', 'Index.csv', REPORT]);
    expect(zip.read('Inbox.mbox')).toEqual(await bytesOf(await messagesToMbox(mailbox, ['m1', 'm2'])));
    expect(zip.read('Inbox/Projects.mbox')).toEqual(await bytesOf(await messagesToMbox(mailbox, ['m3'])));
    expect(zip.read('Sent Items.mbox')).toEqual(await bytesOf(await messagesToMbox(mailbox, ['m4'])));
    const rows = await readCsv(zip.read('Index.csv'));
    expect(rows.slice(1).map((row) => row[11])).toEqual(['Inbox.mbox', 'Inbox.mbox', 'Inbox/Projects.mbox', 'Sent Items.mbox']);
  });

  it('passes original sources through unchanged', async () => {
    const source = utf8('Subject: kept\n\nexactly as it was\n');
    const mailbox = new FakeMailbox([{ name: 'All mail', messages: [{ subject: 'kept', source, date: day(21, 1, 2) }] }], 'mbox');
    const zip = await unzip(await exportMailbox(mailbox, EML));
    expect(zip.read('All mail/2024-03-21 0102 - kept.eml')).toEqual(source);
    expect(decoder.decode(zip.read(REPORT))).toContain('Source: mbox file\r\n');
  });

  it('saves attachments next to their messages or under Attachments, named after the message', async () => {
    const mailbox = new FakeMailbox(sampleFolders());
    const beside = await unzip(await exportMailbox(mailbox, { ...EML, selection: { kind: 'folders', folderIds: ['projects'] }, attachments: 'beside' }));
    expect(beside.files.map((file) => file.name)).toEqual([
      'Inbox/Projects/2024-03-23 1845 - Budget.eml',
      'Inbox/Projects/2024-03-23 1845 - Budget - budget.xlsx',
      'Inbox/Projects/2024-03-23 1845 - Budget - notes.txt',
      REPORT,
    ]);
    expect(beside.read('Inbox/Projects/2024-03-23 1845 - Budget - budget.xlsx')).toEqual(noise(3000, 1));
    expect(beside.files[1].modified).toEqual(zipTime(day(23, 18, 45)));
    // The attachment went into the message and into its own file, and was still read only once.
    expect(mailbox.calls.filter((call) => call.startsWith('attachment'))).toEqual(['attachment m3/a1', 'attachment m3/a2']);

    const separate = await unzip(await exportMailbox(mailbox, { ...EML, messages: 'mbox', attachments: 'separate' }));
    expect(separate.files.map((file) => file.name)).toEqual([
      'Attachments/Inbox/Projects/2024-03-23 1845 - Budget - budget.xlsx',
      'Attachments/Inbox/Projects/2024-03-23 1845 - Budget - notes.txt',
      'Inbox.mbox',
      'Inbox/Projects.mbox',
      'Sent Items.mbox',
      REPORT,
    ]);
    expect(decoder.decode(separate.read('Attachments/Inbox/Projects/2024-03-23 1845 - Budget - notes.txt'))).toBe('notes\n');
  });

  it.runIf(hasFonts && hasPdfTools)('writes one PDF per message, the same as messageToPdf gives', async () => {
    const pdf = { fonts: [font('NotoSans-Regular.ttf')], boldFont: font('NotoSans-Bold.ttf') };
    const mailbox = new FakeMailbox(sampleFolders());
    const zip = await unzip(await exportMailbox(mailbox, { ...EML, messages: 'pdf', attachments: 'beside', timeZone: 'Asia/Kolkata', pdf }));

    expect(zip.files.map((file) => file.name)).toEqual([
      'Inbox/2024-03-21 1935 - First.pdf',
      'Inbox/2024-03-22 1430 - Second.pdf',
      'Inbox/Projects/2024-03-24 0015 - Budget.pdf',
      'Inbox/Projects/2024-03-24 0015 - Budget - budget.xlsx',
      'Inbox/Projects/2024-03-24 0015 - Budget - notes.txt',
      'Sent Items/2024-03-24 1300 - Reply.pdf',
      REPORT,
    ]);
    const single = await messageToPdf(mailbox, 'm3', { ...pdf, timeZone: 'Asia/Kolkata' });
    expect(zip.read('Inbox/Projects/2024-03-24 0015 - Budget.pdf')).toEqual(await bytesOf(single));
    const facts = await inspectPdf(zip.read('Inbox/2024-03-22 1430 - Second.pdf'));
    expect(facts.sound, facts.checkOutput).toBe(true);
    expect(facts.text).toContain('Friday, 22 March 2024, 14:30:30 (UTC+05:30)');
    expect(facts.text).toContain('two');
    expect(decoder.decode(zip.read(REPORT))).toContain('Dates are shown in: Asia/Kolkata\r\n');
  });

  it('gives files names that Windows and macOS accept, bounded and unique within their folder', async () => {
    const mailbox = new FakeMailbox([
      {
        name: 'Q1/Q2: "plans" <draft>',
        messages: [
          { subject: 'Re: What? A/B test *results* | "final" <v2>', date: day(21, 14, 5) },
          { subject: 'Same subject', date: day(21, 14, 5) },
          { subject: 'same SUBJECT', date: day(21, 14, 5) },
          { subject: 'Same subject', date: day(21, 14, 5) },
          { subject: '', date: day(21, 14, 5) },
          { subject: '   ...   ', date: null },
          { subject: 'CON', date: null },
          { subject: 'trailing dots and spaces. . .', date: null },
          { subject: 'tab\there\r\nand a line break', date: null },
          { subject: `${'Very long subject '.repeat(30)}end`, date: day(21, 14, 5) },
          { subject: `${'とても長い件名'.repeat(30)}`, date: day(21, 14, 5) },
          { subject: 'invisible\u202egnp.exe\u200b marks', date: null },
          {
            subject: 'Files',
            date: null,
            attachments: [
              { fileName: 'same.txt', data: utf8('1') },
              { fileName: 'SAME.TXT', data: utf8('2') },
              { fileName: '../../etc/passwd', data: utf8('3') },
              { fileName: '', contentType: 'image/png', data: utf8('4') },
              { fileName: `${'long name '.repeat(40)}.final.docx`, data: utf8('5') },
              { fileName: 'aux.txt', data: utf8('6') },
            ],
          },
        ],
      },
      { name: 'Q1-Q2 plans draft', messages: [{ subject: 'Other folder', date: null }] },
      { name: 'Attachments', messages: [{ subject: 'In a folder that shares a name with the export', date: null }] },
      { name: 'aux', messages: [{ subject: 'Reserved folder name', date: null }] },
      { name: '', messages: [{ subject: 'Nameless folder', date: null }] },
    ]);
    const zip = await unzip(await exportMailbox(mailbox, { ...EML, attachments: 'beside' }));
    const names = zip.files.map((file) => file.name);

    expect(names).toEqual([
      'Q1-Q2 plans draft/2024-03-21 1405 - Re What A-B test results - final v2.eml',
      'Q1-Q2 plans draft/2024-03-21 1405 - Same subject.eml',
      'Q1-Q2 plans draft/2024-03-21 1405 - same SUBJECT (2).eml',
      'Q1-Q2 plans draft/2024-03-21 1405 - Same subject (3).eml',
      'Q1-Q2 plans draft/2024-03-21 1405 - No subject.eml',
      'Q1-Q2 plans draft/No subject.eml',
      'Q1-Q2 plans draft/_CON.eml',
      'Q1-Q2 plans draft/trailing dots and spaces.eml',
      'Q1-Q2 plans draft/tab here and a line break.eml',
      `Q1-Q2 plans draft/2024-03-21 1405 - ${'Very long subject '.repeat(5).trim()}.eml`,
      `Q1-Q2 plans draft/2024-03-21 1405 - ${'とても長い件名'.repeat(30).slice(0, 30)}.eml`,
      'Q1-Q2 plans draft/invisiblegnp.exe marks.eml',
      'Q1-Q2 plans draft/Files.eml',
      'Q1-Q2 plans draft/Files - same.txt',
      'Q1-Q2 plans draft/Files - SAME (2).TXT',
      'Q1-Q2 plans draft/Files - etc-passwd',
      'Q1-Q2 plans draft/Files - attachment.png',
      `Q1-Q2 plans draft/Files - ${'long name '.repeat(9).trim()}.docx`,
      'Q1-Q2 plans draft/Files - aux.txt',
      'Q1-Q2 plans draft (2)/Other folder.eml',
      'Attachments (2)/In a folder that shares a name with the export.eml',
      '_aux/Reserved folder name.eml',
      'Folder/Nameless folder.eml',
      REPORT,
    ]);
    for (const name of names) {
      for (const part of name.split('/')) {
        expect(part).not.toMatch(/[<>:"\\|?*\u0000-\u001f]/);
        expect(part).not.toMatch(/^[ .]|[ .]$/);
        expect(utf8(part).length).toBeLessThanOrEqual(255);
      }
    }
    expect(new Set(names.map((name) => name.toLowerCase())).size).toBe(names.length);
  });

  it('lets no folder, subject or attachment name from the mailbox reach outside its place in the ZIP', async () => {
    const mailbox = new FakeMailbox([
      {
        name: '../../outside',
        messages: [
          { subject: '../../../etc/cron.d/job', date: null },
          { subject: '/absolute/path', date: null },
          { subject: 'LPT1', date: null },
          { subject: 'ends with dots...   ', date: null },
          { subject: 'null\u0000byte and\ttab', date: null },
          {
            subject: 'Attach',
            date: null,
            attachments: [
              { fileName: 'C:\\Users\\me\\secret.docx', data: utf8('1') },
              { fileName: 'invoice\u202efdp.exe', data: utf8('2') },
              { fileName: '.htaccess', data: utf8('3') },
              { fileName: 'trailing. . ', data: utf8('4') },
              { fileName: '..', data: utf8('5') },
              { fileName: 'a/b\\c|d.txt', data: utf8('6') },
              { fileName: 'COM1', data: utf8('7') },
              { fileName: '\u0000', data: utf8('8') },
              { fileName: `name.${'x'.repeat(40)}`, data: utf8('9') },
            ],
          },
        ],
      },
      { name: 'C:\\Windows\\System32', messages: [{ subject: 'drive', date: null }] },
      { name: '..', messages: [{ subject: 'dots', date: null }] },
      { name: 'nul.txt', messages: [{ subject: 'device', date: null }] },
      { name: 'con\u0000cealed/\u202ename', messages: [{ subject: 'hidden marks', date: null }] },
    ]);
    const beside = await unzip(await exportMailbox(mailbox, { ...EML, attachments: 'beside' }));
    const names = beside.files.map((file) => file.name);
    // A slash becomes a hyphen, and leading dots and hyphens go: "../../outside" is one ordinary directory name.
    expect(names).toEqual([
      'outside/etc-cron.d-job.eml',
      'outside/absolute-path.eml',
      'outside/_LPT1.eml',
      'outside/ends with dots.eml',
      'outside/null byte and tab.eml',
      'outside/Attach.eml',
      'outside/Attach - C -Users-me-secret.docx',
      'outside/Attach - invoicefdp.exe',
      'outside/Attach - htaccess',
      'outside/Attach - trailing',
      'outside/Attach - attachment',
      'outside/Attach - a-b-c-d.txt',
      'outside/Attach - COM1',
      'outside/Attach - attachment (2)',
      `outside/Attach - name.${'x'.repeat(40)}`,
      'C -Windows-System32/drive.eml',
      'Folder/dots.eml',
      '_nul.txt/device.eml',
      'con cealed-name/hidden marks.eml',
      REPORT,
    ]);

    const separate = await unzip(await exportMailbox(mailbox, { ...EML, messages: 'mbox', attachments: 'separate' }));
    for (const name of [...names, ...separate.files.map((file) => file.name)]) {
      expect(name).not.toMatch(/^\/|[\\:\u0000-\u001f\u202a-\u202e]/);
      for (const part of name.split('/')) {
        expect(part).not.toBe('');
        expect(part).not.toMatch(/^[-. ]|[ .]$/);
        expect(part).not.toMatch(/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i);
      }
    }
    expect(separate.files.map((file) => file.name).slice(0, 3)).toEqual([
      'Attachments/outside/Attach - C -Users-me-secret.docx',
      'Attachments/outside/Attach - invoicefdp.exe',
      'Attachments/outside/Attach - htaccess',
    ]);
  });

  describe('a mailbox whose folders share messages', () => {
    // As in a Google Takeout file: every label is a folder, and a message is listed under each of its labels.
    function labelled(): FakeMailbox {
      return new FakeMailbox(
        [
          {
            id: 'inbox',
            name: 'Inbox',
            messages: [
              { id: 'a', subject: 'Inbox, important and work', date: day(21, 8, 0) },
              { id: 'b', subject: 'Inbox and work', date: day(21, 9, 0) },
            ],
          },
          { id: 'important', name: 'Important', messages: [{ id: 'c', subject: 'Only important', date: day(21, 10, 0) }], also: ['a', 'd'] },
          // "d" names Work as its folder, but Important lists it first.
          { id: 'work', name: 'Work', messages: [{ id: 'd', subject: 'Work and important', date: day(21, 11, 0) }], also: ['a', 'b'] },
        ],
        'mbox',
      );
    }

    it('writes each message once, in the first folder that lists it, and counts it once', async () => {
      const mailbox = labelled();
      expect(mailbox.folders.map((folder) => folder.messageCount)).toEqual([2, 3, 3]);
      expect(mailbox.messageCount).toBe(4);
      const progress: ExportProgress[] = [];
      const zip = await unzip(await exportMailbox(mailbox, { ...EML, index: 'csv' }, (step) => progress.push(step)));

      expect(zip.files.map((file) => file.name)).toEqual([
        'Inbox/2024-03-21 0800 - Inbox, important and work.eml',
        'Inbox/2024-03-21 0900 - Inbox and work.eml',
        'Important/2024-03-21 1000 - Only important.eml',
        'Important/2024-03-21 1100 - Work and important.eml',
        'Index.csv',
        REPORT,
      ]);
      expect(progress).toEqual([
        { done: 1, total: 4, failed: 0 },
        { done: 2, total: 4, failed: 0 },
        { done: 3, total: 4, failed: 0 },
        { done: 4, total: 4, failed: 0 },
      ]);
      expect(mailbox.calls.filter((call) => call.startsWith('message'))).toEqual(['message a', 'message b', 'message c', 'message d']);
      expect((await readCsv(zip.read('Index.csv'))).slice(1).map((row) => [row[0], row[7]])).toEqual([
        ['Inbox', 'Inbox, important and work'],
        ['Inbox', 'Inbox and work'],
        ['Important', 'Only important'],
        ['Important', 'Work and important'],
      ]);
      const report = decoder.decode(zip.read(REPORT));
      expect(report).toContain('Exported: 4 messages\r\n');
      expect(report).toContain('Folders\r\n  Inbox: 2\r\n  Important: 2\r\n  Work: 0\r\n');
    });

    it('does the same for chosen folders and for one .mbox per folder', async () => {
      const mailbox = labelled();
      const progress: ExportProgress[] = [];
      const request: ExportRequest = { ...EML, selection: { kind: 'folders', folderIds: ['work', 'important'] } };
      const chosen = await unzip(await exportMailbox(mailbox, request, (step) => progress.push(step)));
      // Important comes first in the mailbox, so it takes the two messages that Work lists as well.
      expect(chosen.files.map((file) => file.name)).toEqual([
        'Important/2024-03-21 1000 - Only important.eml',
        'Important/2024-03-21 0800 - Inbox, important and work.eml',
        'Important/2024-03-21 1100 - Work and important.eml',
        'Work/2024-03-21 0900 - Inbox and work.eml',
        REPORT,
      ]);
      // The two folders list six messages between them, but the mailbox holds only four.
      expect(progress.map((step) => step.total)).toEqual([4, 4, 4, 4]);

      const boxes = await unzip(await exportMailbox(labelled(), { ...EML, messages: 'mbox' }));
      expect(boxes.files.map((file) => file.name)).toEqual(['Inbox.mbox', 'Important.mbox', REPORT]);
      const subjects = (name: string): string[] =>
        decoder.decode(boxes.read(name)).match(/^Subject: .*$/gm) ?? [];
      expect(subjects('Inbox.mbox')).toEqual(['Subject: Inbox, important and work', 'Subject: Inbox and work']);
      expect(subjects('Important.mbox')).toEqual(['Subject: Only important', 'Subject: Work and important']);
    });

    it('corrects the total at the end when chosen folders overlap by more than the mailbox can tell', async () => {
      const mailbox = labelled();
      const progress: ExportProgress[] = [];
      await exportMailbox(mailbox, { ...EML, selection: { kind: 'folders', folderIds: ['inbox', 'work'] } }, (step) => progress.push(step));
      // Inbox and Work list five messages; three are distinct, which only reading both shows.
      expect(progress).toEqual([
        { done: 1, total: 4, failed: 0 },
        { done: 2, total: 4, failed: 0 },
        { done: 3, total: 4, failed: 0 },
        { done: 3, total: 3, failed: 0 },
      ]);
    });
  });

  describe('without message files', () => {
    it('exports only the attachments', async () => {
      const mailbox = new FakeMailbox(sampleFolders());
      const progress: ExportProgress[] = [];
      const request: ExportRequest = { ...EML, messages: 'none', attachments: 'separate' };
      const zip = await unzip(await exportMailbox(mailbox, request, (step) => progress.push(step)));

      expect(zip.files.map((file) => file.name)).toEqual([
        'Attachments/Inbox/Projects/2024-03-23 1845 - Budget - budget.xlsx',
        'Attachments/Inbox/Projects/2024-03-23 1845 - Budget - notes.txt',
        REPORT,
      ]);
      expect(zip.read('Attachments/Inbox/Projects/2024-03-23 1845 - Budget - budget.xlsx')).toEqual(noise(3000, 1));
      expect(progress.at(-1)).toEqual({ done: 4, total: 4, failed: 0 });
      // No message is built for this: nothing asks for a source.
      expect(mailbox.calls.filter((call) => call.startsWith('source'))).toEqual([]);
      const report = decoder.decode(zip.read(REPORT));
      expect(report).toContain('Messages: not written as files\r\n');
      expect(report).toContain('Read: 4 messages\r\nAttachments saved: 2\r\nNot exported: nothing. Every selected message was read.\r\n');

      const beside = await unzip(await exportMailbox(mailbox, { ...EML, messages: 'none', attachments: 'beside' }));
      expect(beside.files.map((file) => file.name)).toEqual([
        'Inbox/Projects/2024-03-23 1845 - Budget - budget.xlsx',
        'Inbox/Projects/2024-03-23 1845 - Budget - notes.txt',
        REPORT,
      ]);
    });

    it('exports only the index, which then names no files', async () => {
      const mailbox = new FakeMailbox(sampleFolders());
      const zip = await unzip(await exportMailbox(mailbox, { ...EML, messages: 'none', index: 'xlsx' }));

      expect(zip.files.map((file) => file.name)).toEqual(['Index.xlsx', REPORT]);
      const sheet = await readXlsx(zip.read('Index.xlsx'));
      expect(sheet.rows[0].map((cell) => cell.value)).toEqual([
        'Folder', 'Date (UTC)', 'From name', 'From address', 'To', 'Cc', 'Bcc', 'Subject', 'Attachments', 'Attachment names', 'Message ID',
      ]);
      expect(sheet.rows.slice(1).map((row) => row[7].value)).toEqual(['First', 'Second', 'Budget', 'Reply']);
      expect(mailbox.calls.filter((call) => !call.startsWith('list') && !call.startsWith('message'))).toEqual([]);
    });

    it('carries on past a message or an attachment that cannot be read', async () => {
      const mailbox = new FakeMailbox([
        {
          name: 'Inbox',
          messages: [
            { subject: 'Unreadable', date: day(21, 14, 5), broken: new Error('XML is cut off') },
            {
              subject: 'Mixed',
              date: day(22, 9, 0),
              attachments: [
                { fileName: 'damaged.pdf', data: new Error('bad CRC') },
                { fileName: 'ok.txt', data: utf8('ok') },
              ],
            },
          ],
        },
      ]);
      const progress: ExportProgress[] = [];
      const request: ExportRequest = { ...EML, messages: 'none', attachments: 'beside', index: 'csv' };
      const zip = await unzip(await exportMailbox(mailbox, request, (step) => progress.push(step)));

      expect(zip.files.map((file) => file.name)).toEqual(['Inbox/2024-03-22 0900 - Mixed - ok.txt', 'Index.csv', REPORT]);
      expect(progress).toEqual([
        { done: 1, total: 2, failed: 1 },
        { done: 2, total: 2, failed: 1 },
      ]);
      const report = decoder.decode(zip.read(REPORT));
      expect(report).toContain('Read: 1 message\r\nAttachments saved: 1\r\nNot exported: 1 message, 1 other item. They are listed below.\r\n');
      expect(report).toContain('1. Message: Inbox, 2024-03-21 14:05, “Unreadable”\r\n   Reason: XML is cut off\r\n');
      expect(report).toContain('2. Attachment damaged.pdf: Inbox, 2024-03-22 09:00, “Mixed”, <m2@fake.example>\r\n   Reason: bad CRC\r\n');
    });

    it('rejects a request that asks for nothing at all', async () => {
      const mailbox = new FakeMailbox(sampleFolders());
      expect((await failureOf(exportMailbox(mailbox, { ...EML, messages: 'none' }))).code).toBe('bad-request');
      expect(mailbox.calls).toEqual([]);
    });
  });

  it('exports exactly the folders or messages that were selected', async () => {
    const mailbox = new FakeMailbox(sampleFolders());
    const folders = await unzip(await exportMailbox(mailbox, { ...EML, selection: { kind: 'folders', folderIds: ['sent', 'inbox'] } }));
    // Folders come in the mailbox's own order, and Inbox does not bring its subfolder along.
    expect(folders.files.map((file) => file.name)).toEqual([
      'Inbox/2024-03-21 1405 - First.eml',
      'Inbox/2024-03-22 0900 - Second.eml',
      'Sent Items/2024-03-24 0730 - Reply.eml',
      REPORT,
    ]);

    const messages = await unzip(await exportMailbox(mailbox, { ...EML, selection: { kind: 'messages', messageIds: ['m4', 'm1', 'm4'] } }));
    expect(messages.files.map((file) => file.name)).toEqual([
      'Sent Items/2024-03-24 0730 - Reply.eml',
      'Inbox/2024-03-21 1405 - First.eml',
      REPORT,
    ]);
    expect(decoder.decode(messages.read(REPORT))).toContain('Folders\r\n  Sent Items: 1\r\n  Inbox: 1\r\n');
  });

  it('reports progress after every message', async () => {
    const mailbox = new FakeMailbox(sampleFolders());
    const progress: ExportProgress[] = [];
    await exportMailbox(mailbox, EML, (step) => progress.push(step));
    expect(progress).toEqual([
      { done: 1, total: 4, failed: 0 },
      { done: 2, total: 4, failed: 0 },
      { done: 3, total: 4, failed: 0 },
      { done: 4, total: 4, failed: 0 },
    ]);
  });

  it('handles one message at a time, listing folders page by page', async () => {
    const mailbox = new FakeMailbox([{ name: 'Big', messages: Array.from({ length: 450 }, (_, index) => ({ subject: `Message ${index}`, date: null })) }]);
    const zip = await unzip(await exportMailbox(mailbox, EML));

    expect(zip.files).toHaveLength(451);
    expect(mailbox.maxPending).toBe(1);
    expect(mailbox.calls.filter((call) => call.startsWith('list'))).toEqual(['list f1 0', 'list f1 200', 'list f1 400']);
    // Each message is read, then asked for its source, before the next one is touched.
    expect(mailbox.calls.slice(1, 7)).toEqual(['message m1', 'source m1', 'message m2', 'source m2', 'message m3', 'source m3']);
  });

  it('records what cannot be exported in the report and carries on', async () => {
    const mailbox = new FakeMailbox([
      {
        name: 'Inbox',
        messages: [
          { subject: 'Fine', date: day(21, 14, 5) },
          { subject: 'Unreadable', date: day(22, 9, 0), broken: new Error('XML is cut off\n  at byte 1234') },
          {
            subject: 'Bad attachment',
            date: day(23, 18, 45),
            attachments: [
              { fileName: 'ok.txt', data: utf8('ok') },
              { fileName: 'damaged.pdf', data: new Error('bad CRC') },
            ],
          },
          { subject: 'Also fine', date: day(24, 7, 30) },
        ],
      },
      { name: 'Broken folder', broken: new Error('index is missing'), messages: [{ subject: 'Never listed' }] },
    ]);
    const progress: ExportProgress[] = [];
    const zip = await unzip(await exportMailbox(mailbox, { ...EML, index: 'csv' }, (step) => progress.push(step)));

    expect(zip.files.map((file) => file.name)).toEqual([
      'Inbox/2024-03-21 1405 - Fine.eml',
      'Inbox/2024-03-24 0730 - Also fine.eml',
      'Index.csv',
      REPORT,
    ]);
    // The broken folder said it held one message; the last call corrects the total to what was found.
    expect(progress).toEqual([
      { done: 1, total: 5, failed: 0 },
      { done: 2, total: 5, failed: 1 },
      { done: 3, total: 5, failed: 2 },
      { done: 4, total: 5, failed: 2 },
      { done: 4, total: 4, failed: 2 },
    ]);
    expect((await readCsv(zip.read('Index.csv'))).slice(1).map((row) => row[7])).toEqual(['Fine', 'Also fine']);

    const report = decoder.decode(zip.read(REPORT));
    expect(report).toContain('Exported: 2 messages\r\n');
    expect(report).toContain('Not exported: 2 messages, 1 other item. They are listed below.\r\n');
    expect(report).toContain('  Inbox: 2 (2 not exported)\r\n  Broken folder: 0\r\n');
    expect(report).toContain(
      'Not exported\r\n' +
        '1. Message: Inbox, 2024-03-22 09:00, “Unreadable”\r\n' +
        '   Reason: XML is cut off at byte 1234\r\n' +
        '2. Message: Inbox, 2024-03-23 18:45, “Bad attachment”\r\n' +
        '   Reason: bad CRC\r\n' +
        '3. Folder: Broken folder\r\n' +
        '   Reason: Its messages from number 1 on could not be listed: index is missing\r\n',
    );
  });

  it.runIf(hasFonts)('loses only the attachment, not the message, when the messages are PDFs', async () => {
    const mailbox = new FakeMailbox([
      {
        name: 'Inbox',
        messages: [
          {
            subject: 'Bad attachment',
            date: day(23, 18, 45),
            messageId: '<bad@example.com>',
            attachments: [
              { fileName: 'ok.txt', data: utf8('ok') },
              { fileName: 'damaged.pdf', data: new Error('bad CRC') },
            ],
          },
        ],
      },
    ]);
    const progress: ExportProgress[] = [];
    const request: ExportRequest = { ...EML, messages: 'pdf', attachments: 'separate', pdf: { fonts: [font('NotoSans-Regular.ttf')] } };
    const zip = await unzip(await exportMailbox(mailbox, request, (step) => progress.push(step)));

    expect(zip.files.map((file) => file.name)).toEqual([
      'Inbox/2024-03-23 1845 - Bad attachment.pdf',
      'Attachments/Inbox/2024-03-23 1845 - Bad attachment - ok.txt',
      REPORT,
    ]);
    expect(progress).toEqual([{ done: 1, total: 1, failed: 0 }]);
    const report = decoder.decode(zip.read(REPORT));
    expect(report).toContain('Exported: 1 message\r\n');
    expect(report).toContain('Not exported: 0 messages, 1 other item. They are listed below.\r\n');
    expect(report).toContain('1. Attachment damaged.pdf: Inbox, 2024-03-23 18:45, “Bad attachment”, <bad@example.com>\r\n   Reason: bad CRC\r\n');
  });

  it('records a selected message that does not exist', async () => {
    const mailbox = new FakeMailbox(sampleFolders());
    const zip = await unzip(await exportMailbox(mailbox, { ...EML, selection: { kind: 'messages', messageIds: ['m1', 'gone'] } }));
    expect(zip.files.map((file) => file.name)).toEqual(['Inbox/2024-03-21 1405 - First.eml', REPORT]);
    expect(decoder.decode(zip.read(REPORT))).toContain('1. Message: id gone\r\n   Reason: No message gone\r\n');
  });

  it('stops when the signal is aborted and rejects with MailExportError', async () => {
    const mailbox = new FakeMailbox([{ name: 'Inbox', messages: Array.from({ length: 50 }, () => ({})) }]);
    const controller = new AbortController();
    const run = exportMailbox(mailbox, EML, (step) => step.done === 3 && controller.abort(), controller.signal);
    expect((await failureOf(run)).code).toBe('aborted');
    expect(mailbox.calls.filter((call) => call.startsWith('message'))).toEqual(['message m1', 'message m2', 'message m3']);

    const already = new AbortController();
    already.abort();
    expect((await failureOf(exportMailbox(mailbox, { ...EML, index: 'xlsx' }, undefined, already.signal))).code).toBe('aborted');
  });

  it('rejects a request it cannot carry out before reading anything', async () => {
    const mailbox = new FakeMailbox(sampleFolders());
    const unknownFolder = exportMailbox(mailbox, { ...EML, selection: { kind: 'folders', folderIds: ['inbox', 'nope'] } });
    expect((await failureOf(unknownFolder)).code).toBe('bad-request');
    expect((await failureOf(exportMailbox(mailbox, { ...EML, messages: 'pdf' }))).code).toBe('bad-request');
    expect((await failureOf(exportMailbox(mailbox, { ...EML, messages: 'pdf', pdf: { fonts: [] } }))).code).toBe('bad-request');
    expect((await failureOf(exportMailbox(mailbox, { ...EML, messages: 'pdf', pdf: { fonts: [noise(100, 1)] } }))).code).toBe('bad-font');
    expect((await failureOf(exportMailbox(mailbox, { ...EML, timeZone: 'Not/AZone' }))).code).toBe('bad-time-zone');
    expect(mailbox.calls).toEqual([]);
  });

  it('puts a message of a folder the mailbox does not list into a folder of its own', async () => {
    const mailbox = new FakeMailbox([{ id: 'known', name: 'Known', messages: [{ subject: 'Stray', date: null }] }]);
    const original = mailbox.message.bind(mailbox);
    mailbox.message = async (id) => ({ ...(await original(id)), folderId: 'vanished' });
    const zip = await unzip(await exportMailbox(mailbox, { ...EML, selection: { kind: 'messages', messageIds: ['m1'] } }));
    expect(zip.files.map((file) => file.name)).toEqual(['Unknown folder/Stray.eml', REPORT]);
    expect(decoder.decode(zip.read(REPORT))).toContain('  (unknown folder): 1\r\n');
  });
});
