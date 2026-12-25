import { describe, expect, it } from 'vitest';
import {
  addressText,
  exportCount,
  exportFileName,
  exportLabel,
  exportSummary,
  fullDate,
  leftOutReason,
  limitFacts,
  listDate,
  listStatus,
  messages,
  openProblem,
  openingStep,
  senderText,
} from './words';

describe('counts', () => {
  it('names one message and many, with thousands grouped', () => {
    expect(messages(1)).toBe('1 message');
    expect(messages(0)).toBe('0 messages');
    expect(messages(1204)).toBe('1,204 messages');
    expect(exportCount(412, 1204)).toBe('412 of 1,204 messages');
  });
});

describe('the line over the list', () => {
  const off = { kind: 'off' } as const;

  it('counts the folder, what a filter found in it, and what is ticked', () => {
    expect(listStatus(40, off, null, 0)).toBe('40 messages');
    expect(listStatus(40, off, null, 2)).toBe('40 messages, 2 ticked');
    expect(listStatus(1204, { kind: 'found', count: 1 }, null, 0)).toBe('1 of 1,204 messages matches');
    expect(listStatus(40, { kind: 'found', count: 0 }, null, 2)).toBe('0 of 40 messages match, 2 ticked');
  });

  it('says how far a search or the ticking has got', () => {
    expect(listStatus(1204, { kind: 'reading', done: 300, total: 1204 }, null, 0)).toBe('Reading 300 of 1,204 messages');
    expect(listStatus(1204, off, { done: 300, total: 1204 }, 5)).toBe('Reading 300 of 1,204 messages, 5 ticked');
  });

  it('stays one sentence when the folder could not be searched', () => {
    expect(listStatus(40, { kind: 'failed' }, null, 0)).toBe('This folder could not be searched');
    expect(listStatus(40, { kind: 'failed' }, null, 2)).toBe('This folder could not be searched, 2 ticked');
  });
});

describe('why a file did not open', () => {
  it.each([
    ['olm', 'not-olm', 'notes.zip', 'notes.zip is not an Outlook for Mac archive.'],
    ['olm', 'not-olm', 'Backup.PST', 'Backup.PST is an Outlook for Windows data file.'],
    ['olm', 'no-mail', 'contacts.olm', 'contacts.olm holds no mail.'],
    ['olm', 'damaged', 'big.olm', 'big.olm is cut short or damaged.'],
    ['mbox', 'not-mbox', 'takeout-20240321.zip', 'takeout-20240321.zip is still packed.'],
    ['mbox', 'not-mbox', 'takeout.tgz', 'takeout.tgz is still packed.'],
    ['mbox', 'not-mbox', 'photo.jpg', 'photo.jpg is not an mbox file.'],
    ['mbox', 'empty', 'Inbox.mbox', 'Inbox.mbox is empty.'],
    ['messages', 'not-msg', 'report.msg', 'report.msg is not an Outlook message file.'],
    ['messages', 'not-eml', 'report.eml', 'report.eml is not an email message file.'],
    ['messages', 'wrong-type', 'report.docx', 'report.docx is not an email message file.'],
    ['olm', 'unreadable', 'mail.olm', 'mail.olm could not be read from your computer.'],
    ['olm', 'worker-crashed', 'mail.olm', 'The tool stopped before mail.olm was open.'],
    ['olm', undefined, 'mail.olm', 'mail.olm could not be opened.'],
    ['olm', 'something-new', 'mail.olm', 'mail.olm could not be opened.'],
  ] as const)('on the %s page, for %s: %s', (kind, code, name, message) => {
    const problem = openProblem(kind, code, name);
    expect(problem.message).toBe(message);
    // Every problem says what to do next, in whole sentences.
    expect(problem.advice).toMatch(/^[A-Z].*\.$/);
  });

  it('gives a phrase for each file left out of several', () => {
    expect(['not-olm', 'no-mail', 'not-mbox', 'not-msg', 'not-eml', 'wrong-type', 'empty', 'damaged', 'unreadable', 'other'].map(leftOutReason)).toEqual([
      'not an Outlook for Mac archive',
      'no mail in it',
      'not an mbox file',
      'not an Outlook message file',
      'not an email message file',
      'not an email message file',
      'empty',
      'cut short or damaged',
      'the browser could not read it',
      'could not be opened',
    ]);
  });
});

describe('what is under way while files are opened', () => {
  it('counts bytes for an mbox, and only names the step for the rest', () => {
    expect(openingStep({ path: 'a.mbox', done: 1_288_490_189, total: 6_442_450_944, unit: 'bytes' })).toEqual({
      label: 'Finding the messages',
      count: '1.2 GB of 6 GB',
    });
    expect(openingStep({ path: 'a.olm', done: 8192, total: 60000, unit: 'entries' })).toEqual({ label: 'Reading the list of folders' });
    expect(openingStep({ path: '', done: 0, total: 240, unit: 'files' })).toEqual({ label: 'Checking 240 files' });
    expect(openingStep(null)).toEqual({ label: 'Reading the list of folders' });
  });
});

describe('people and dates', () => {
  it('writes an address the way mail programs do, with whatever the message has', () => {
    expect(addressText({ name: 'Ada Osei', address: 'ada@example.com' })).toBe('Ada Osei <ada@example.com>');
    expect(addressText({ name: '', address: 'ada@example.com' })).toBe('ada@example.com');
    expect(addressText({ name: 'ada@example.com', address: 'ada@example.com' })).toBe('ada@example.com');
    expect(addressText({ name: 'Undisclosed recipients', address: '' })).toBe('Undisclosed recipients');
    expect(senderText({ name: 'Ada Osei', address: 'ada@example.com' })).toBe('Ada Osei');
    expect(senderText({ name: '', address: 'ada@example.com' })).toBe('ada@example.com');
    expect(senderText(null)).toBe('');
  });

  it("tells a date by the reader's clock, and says which clock that is", () => {
    const sent = new Date(Date.UTC(2024, 2, 21, 19, 5));
    expect(listDate(sent, 'UTC')).toBe('21 Mar 2024');
    // Half past midnight on the next day in India.
    expect(listDate(sent, 'Asia/Kolkata')).toBe('22 Mar 2024');
    expect(fullDate(sent, 'UTC')).toBe('Thursday 21 March 2024 at 19:05 UTC');
    expect(fullDate(sent, 'Asia/Kolkata')).toBe('Friday 22 March 2024 at 00:35 GMT+5:30');
    expect(listDate(null)).toBe('');
    expect(fullDate(new Date(Number.NaN))).toBe('');
  });
});

describe('an export in words', () => {
  it('says on the button exactly what will happen', () => {
    expect(exportLabel('pdf', 1204)).toBe('Download 1,204 messages as PDF');
    expect(exportLabel('eml', 1)).toBe('Download 1 message as EML');
    expect(exportLabel('mbox', 46)).toBe('Download 46 messages as MBOX');
    expect(exportLabel('index', 46)).toBe('Download a list of 46 messages');
    expect(exportLabel('attachments', 46)).toBe('Download the attachments of 46 messages');
  });

  it('says where an export without a plan stops', () => {
    expect(limitFacts(1204)).toBe('This export has 1,204 messages. Without a plan an export stops at 25.');
  });

  it('says how many messages the ZIP holds, how many it does not, and where the reasons are', () => {
    const all = { of: null, failed: 0 };
    expect(exportSummary({ ...all, format: 'pdf', exported: 1204 })).toBe('It holds 1,204 messages.');
    expect(exportSummary({ ...all, format: 'eml', exported: 1 })).toBe('It holds 1 message.');
    expect(exportSummary({ ...all, format: 'eml', exported: 1201, failed: 3 })).toBe(
      'It holds 1,201 messages. 3 messages could not be read and were left out: the report inside the ZIP names each one with the reason.',
    );
    expect(exportSummary({ ...all, format: 'mbox', exported: 45, failed: 1 })).toBe(
      'It holds 45 messages. 1 message could not be read and was left out: the report inside the ZIP names it with the reason.',
    );
    expect(exportSummary({ ...all, format: 'index', exported: 46 })).toBe('It lists 46 messages.');
    expect(exportSummary({ ...all, format: 'attachments', exported: 46 })).toBe('It holds what was attached to 46 messages.');
  });

  it('says of how many messages a free export holds the first', () => {
    const free = { of: 600, exported: 25, failed: 0 };
    expect(exportSummary({ ...free, format: 'eml' })).toBe('It holds the first 25 of 600 messages.');
    expect(exportSummary({ ...free, format: 'index' })).toBe('It lists the first 25 of 600 messages.');
    expect(exportSummary({ ...free, format: 'attachments' })).toBe('It holds what was attached to the first 25 of 600 messages.');
    expect(exportSummary({ format: 'pdf', of: 600, exported: 24, failed: 1 })).toBe(
      'It holds 24 messages from the first 25 of 600. 1 message could not be read and was left out: the report inside the ZIP names it with the reason.',
    );
  });

  it('names the ZIP after what was opened and what was exported', () => {
    expect(exportFileName('Ada Osei.olm', 'pdf')).toBe('Ada Osei - PDF.zip');
    expect(exportFileName('All mail Including Spam and Trash.mbox', 'eml')).toBe('All mail Including Spam and Trash - EML.zip');
    expect(exportFileName('3 files', 'attachments')).toBe('3 files - attachments.zip');
    expect(exportFileName('archive.2024.olm', 'index')).toBe('archive.2024 - message list.zip');
  });
});
