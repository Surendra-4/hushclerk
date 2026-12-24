import { describe, expect, it } from 'vitest';
import { MailExportError, messagesToIndex } from '../../src/export/index';
import { FakeMailbox, person } from './support/fake-mailbox';
import { hasPython, readCsv, readXlsx, utf8 } from './support/oracles';

const HEADERS = [
  'Folder',
  'Date (UTC)',
  'From name',
  'From address',
  'To',
  'Cc',
  'Bcc',
  'Subject',
  'Attachments',
  'Attachment names',
  'Message ID',
];

function sampleMailbox(): FakeMailbox {
  return new FakeMailbox([
    {
      id: 'inbox',
      name: 'Inbox',
      messages: [
        {
          subject: 'Quarterly numbers, Q1 "final"',
          from: person('Müller, Jürgen', 'juergen@example.com'),
          to: [person('Ann Lee', 'ann@example.com'), person('', 'bob@example.com')],
          cc: [person('Legal', 'legal@example.com')],
          bcc: [person('Audit', 'audit@example.com')],
          date: new Date(Date.UTC(2024, 2, 21, 14, 5, 9)),
          messageId: 'no-brackets@example.com',
          attachments: [
            { fileName: 'numbers.xlsx', data: utf8('x') },
            { fileName: 'चार्ट.png', data: utf8('y') },
          ],
        },
      ],
    },
    {
      id: 'projects',
      name: 'Projects',
      parent: 'inbox',
      messages: [{ subject: '', from: null, to: [], date: null, messageId: null }],
    },
  ]);
}

describe.skipIf(!hasPython)('messagesToIndex', () => {
  it('writes a workbook that openpyxl reads back, with dates as dates and counts as numbers', async () => {
    const mailbox = sampleMailbox();
    const sheet = await readXlsx(await messagesToIndex(mailbox, mailbox.ids, { format: 'xlsx' }));

    expect(sheet.name).toBe('Messages');
    expect(sheet.rows.map((row) => row.map((cell) => cell.value))).toEqual([
      HEADERS,
      [
        'Inbox',
        '2024-03-21T14:05:09',
        'Müller, Jürgen',
        'juergen@example.com',
        'Ann Lee <ann@example.com>; bob@example.com',
        'Legal <legal@example.com>',
        'Audit <audit@example.com>',
        'Quarterly numbers, Q1 "final"',
        2,
        'numbers.xlsx; चार्ट.png',
        '<no-brackets@example.com>',
      ],
      ['Inbox/Projects', null, null, null, null, null, null, null, 0, null, null],
    ]);
    expect(sheet.rows[1].map((cell) => cell.type)).toEqual(['s', 'd', 's', 's', 's', 's', 's', 's', 'n', 's', 's']);
  });

  it('shows dates on the clock of the time zone asked for, and says which', async () => {
    const mailbox = new FakeMailbox([
      {
        name: 'Inbox',
        messages: [
          { date: new Date(Date.UTC(2024, 2, 21, 20, 5, 9)) },
          // New York is four hours behind UTC in July and five in January.
          { date: new Date(Date.UTC(2024, 6, 1, 3, 30, 0)) },
          { date: new Date(Date.UTC(2024, 0, 1, 3, 30, 0)) },
        ],
      },
    ]);
    const dates = async (timeZone: string): Promise<unknown[]> => {
      const sheet = await readXlsx(await messagesToIndex(mailbox, mailbox.ids, { format: 'xlsx', timeZone }));
      return sheet.rows.map((row) => row[1].value);
    };
    expect(await dates('Asia/Kolkata')).toEqual([
      'Date (Asia/Kolkata)',
      '2024-03-22T01:35:09',
      '2024-07-01T09:00:00',
      '2024-01-01T09:00:00',
    ]);
    expect(await dates('America/New_York')).toEqual([
      'Date (America/New_York)',
      '2024-03-21T16:05:09',
      '2024-06-30T23:30:00',
      '2023-12-31T22:30:00',
    ]);
  });

  it('writes CSV that the csv module reads back', async () => {
    const mailbox = sampleMailbox();
    const csv = await messagesToIndex(mailbox, mailbox.ids, { format: 'csv', timeZone: 'UTC' });
    expect(await readCsv(csv)).toEqual([
      HEADERS,
      [
        'Inbox',
        '2024-03-21 14:05:09',
        'Müller, Jürgen',
        'juergen@example.com',
        'Ann Lee <ann@example.com>; bob@example.com',
        'Legal <legal@example.com>',
        'Audit <audit@example.com>',
        'Quarterly numbers, Q1 "final"',
        '2',
        'numbers.xlsx; चार्ट.png',
        '<no-brackets@example.com>',
      ],
      ['Inbox/Projects', '', '', '', '', '', '', '', '0', '', ''],
    ]);
  });

  it('keeps a spreadsheet program from running text from a message as a formula', async () => {
    const mailbox = new FakeMailbox([
      {
        name: '=Inbox',
        messages: [
          {
            subject: '=HYPERLINK("http://evil.example","Click")',
            from: person('+1 555 0100', '@handle'),
            attachments: [{ fileName: '-rf.txt', data: utf8('x') }],
          },
        ],
      },
    ]);
    const [, row] = await readCsv(await messagesToIndex(mailbox, mailbox.ids, { format: 'csv' }));
    expect(row[0]).toBe("'=Inbox");
    expect(row[2]).toBe("'+1 555 0100");
    expect(row[3]).toBe("'@handle");
    expect(row[7]).toBe('\'=HYPERLINK("http://evil.example","Click")');
    expect(row[9]).toBe("'-rf.txt");

    // In a workbook the cells are typed as text, so the same values are stored as they are.
    const sheet = await readXlsx(await messagesToIndex(mailbox, mailbox.ids, { format: 'xlsx' }));
    expect(sheet.rows[1][7]).toEqual({ value: '=HYPERLINK("http://evil.example","Click")', type: 's' });
    expect(sheet.rows[1][9]).toEqual({ value: '-rf.txt', type: 's' });
  });

  it('reads the messages one at a time, in the order given', async () => {
    const mailbox = new FakeMailbox([{ name: 'Inbox', messages: [{}, {}, {}] }]);
    await messagesToIndex(mailbox, ['m3', 'm1', 'm2'], { format: 'csv' });
    expect(mailbox.calls).toEqual(['message m3', 'message m1', 'message m2']);
    expect(mailbox.maxPending).toBe(1);
  });

  it('rejects a time zone the runtime does not know', async () => {
    const mailbox = sampleMailbox();
    const failure = await messagesToIndex(mailbox, mailbox.ids, { format: 'xlsx', timeZone: 'Mars/Olympus' }).catch(
      (error: unknown) => error,
    );
    expect(failure).toBeInstanceOf(MailExportError);
    expect((failure as MailExportError).code).toBe('bad-time-zone');
  });
});
