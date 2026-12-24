import { describe, expect, it } from 'vitest';
import { MboxError, openMbox } from '../../src/mbox';
import type { Mailbox, OpenProgress } from '../../src/model';
import { bytesOf, fixture, fixtureBytes, fixtureJson, sha256, tracked, wire } from '../mime/support/files';
import { expectToMatchPython, type OracleMessage } from '../mime/support/oracle';

/** One message of a mailbox, as Python's mailbox module found it. See scripts/mime-fixtures.py. */
interface OracleEntry {
  /** Of the message with the quoting of its "From " lines undone. */
  sha256: string;
  size: number;
  /** The labels of its X-Gmail-Labels header; null without one. */
  labels: string[] | null;
  message: OracleMessage;
}

const oracle = fixtureJson<Record<string, OracleEntry[]>>('mbox/oracle.json');

async function rejection(work: Promise<unknown>): Promise<MboxError> {
  const error = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(MboxError);
  return error as MboxError;
}

async function idsIn(mailbox: Mailbox, folderId: string): Promise<string[]> {
  return (await mailbox.list(folderId, 0, 1000)).map((row) => row.id);
}

async function sourceHash(mailbox: Mailbox, id: string): Promise<string> {
  return sha256(await bytesOf((await mailbox.source(id)) ?? new Blob()));
}

describe('a Google Takeout mailbox', () => {
  const entries = oracle.takeout;
  const open = async () => openMbox(await fixture('mbox/takeout.mbox'));

  it('shows Gmail labels as folders: its own first, nested ones under their parents, read state last', async () => {
    const mailbox = await open();

    expect(mailbox.format).toBe('mbox');
    expect(mailbox.folders).toEqual([
      { id: 'label:Inbox', name: 'Inbox', parentId: null, messageCount: 3 },
      { id: 'label:Starred', name: 'Starred', parentId: null, messageCount: 1 },
      { id: 'label:Important', name: 'Important', parentId: null, messageCount: 1 },
      { id: 'label:Sent', name: 'Sent', parentId: null, messageCount: 1 },
      { id: 'label:Archived', name: 'Archived', parentId: null, messageCount: 2 },
      { id: 'label:Spam', name: 'Spam', parentId: null, messageCount: 1 },
      { id: 'label:Trash', name: 'Trash', parentId: null, messageCount: 1 },
      { id: 'label:Category Personal', name: 'Category Personal', parentId: null, messageCount: 1 },
      { id: 'label:Réunions', name: 'Réunions', parentId: null, messageCount: 1 },
      { id: 'label:Work', name: 'Work', parentId: null, messageCount: 1 },
      { id: 'label:Work/Invoices', name: 'Invoices', parentId: 'label:Work', messageCount: 2 },
      { id: 'label:Work/Invoices/2024 €', name: '2024 €', parentId: 'label:Work/Invoices', messageCount: 1 },
      { id: 'label:Opened', name: 'Opened', parentId: null, messageCount: 5 },
      { id: 'label:Unread', name: 'Unread', parentId: null, messageCount: 2 },
    ]);
  });

  it('counts a message once, however many labels it is listed under', async () => {
    const mailbox = await open();
    const listed = mailbox.folders.reduce((total, folder) => total + folder.messageCount, 0);

    expect(mailbox.messageCount).toBe(entries.length);
    expect(mailbox.messageCount).toBe(8);
    expect(listed).toBe(23);
  });

  it('lists a message under each of its labels, in file order', async () => {
    const mailbox = await open();

    for (const folder of mailbox.folders) {
      const label = folder.id.slice('label:'.length);
      const labelled = entries.flatMap((entry, index) => (entry.labels?.includes(label) ? [String(index)] : []));
      expect(await idsIn(mailbox, folder.id), folder.id).toEqual(labelled);
      expect(folder.messageCount, folder.id).toBe(labelled.length);
    }
  });

  it('gives each message back as it was before it was stored', async () => {
    const mailbox = await open();

    for (const [index, entry] of entries.entries()) {
      const source = await mailbox.source(String(index));
      expect(source?.type).toBe('message/rfc822');
      expect(source?.size, `message ${index}`).toBe(entry.size);
      expect(await sourceHash(mailbox, String(index)), `message ${index}`).toBe(entry.sha256);
    }
  });

  it('reads every message as Python reads it', async () => {
    const mailbox = await open();
    for (const [index, entry] of entries.entries()) {
      // Message 6 has no Date header: its date comes from a Received header, which Python does not read.
      const unverified: Record<string, string> = index === 6 ? { date: 'falls back to Received' } : {};
      await expectToMatchPython(mailbox, String(index), { ...entry.message, unverified });
    }
  });

  it('restores body lines that begin with "From "', async () => {
    const mailbox = await open();
    const message = await mailbox.message('2');

    expect(message.text).toBe(
      'First paragraph.\n\n' +
        'From here on the plan changes.\n' +
        '>From a quoted reply that began with From.\n' +
        '>>From twice quoted.\n' +
        'From: this looks like a header but is body text\n\n' +
        'From the desk of nobody\n',
    );
  });

  it('summarises each message from its headers, with the attachment count found while indexing', async () => {
    const mailbox = await open();
    const rows = await mailbox.list('label:Opened', 0, 1000);

    expect(rows.map((row) => [row.id, row.folderId, row.subject, row.attachmentCount])).toEqual([
      ['0', 'label:Opened', 'Quarterly figures', 0],
      ['2', 'label:Opened', 'Lines that begin with From', 0],
      ['3', 'label:Opened', 'Réunion d’équipe — jeudi', 0],
      ['5', 'label:Opened', 'Logo proofs', 3],
      ['7', 'label:Opened', '会議のお知らせ', 0],
    ]);
    for (const row of rows) {
      const message = await mailbox.message(row.id);
      expect(row.from).toEqual(message.from);
      expect(row.to).toEqual(message.to);
      expect(row.date).toEqual(message.date);
      expect(row.attachmentCount).toBe(message.attachments.length);
    }
    expect((await mailbox.list('label:Work', 0, 10))[0]).toMatchObject({ id: '4', attachmentCount: 1 });
    expect((await mailbox.list('label:Spam', 0, 10))[0].date?.toISOString()).toBe('2024-03-19T01:04:05.000Z');
  });

  it('lists the range asked for and nothing past the end', async () => {
    const mailbox = await open();

    expect((await mailbox.list('label:Opened', 1, 2)).map((row) => row.id)).toEqual(['2', '3']);
    expect((await mailbox.list('label:Opened', 4, 10)).map((row) => row.id)).toEqual(['7']);
    expect(await mailbox.list('label:Opened', 5, 10)).toEqual([]);
  });

  it("puts a message at home in the first of its labels' folders", async () => {
    const mailbox = await open();

    expect((await mailbox.message('0')).folderId).toBe('label:Inbox');
    expect((await mailbox.message('3')).folderId).toBe('label:Archived');
    expect((await mailbox.message('5')).folderId).toBe('label:Inbox');
  });

  it('serves attachments of the message opened last without reading it again', async () => {
    const reads: number[] = [];
    const mailbox = await openMbox(tracked(await fixture('mbox/takeout.mbox'), reads));
    const message = await mailbox.message('1');
    reads.length = 0;

    const names: string[] = [];
    for (const attachment of message.attachments) {
      const content = await mailbox.attachment('1', attachment.id);
      expect(content.size).toBe(attachment.size);
      expect(content.type).toBe(attachment.contentType);
      names.push(attachment.fileName);
    }
    expect(names).toEqual(['invoice-2024-03.pdf', 'notes.txt', '€ rates – März.bin']);
    expect(reads).toEqual([]);
  });

  it('reports progress in bytes, ending at the size of the file', async () => {
    const file = await fixture('mbox/takeout.mbox');
    const progress: OpenProgress[] = [];
    await openMbox(file, (update) => progress.push(update));

    expect(progress.at(-1)).toEqual({ done: file.size, total: file.size });
  });
});

describe('a mailbox without Gmail labels', () => {
  it('is one folder with every message', async () => {
    const mailbox = await openMbox(await fixture('mbox/python-mailbox.mbox'));

    expect(mailbox.folders).toEqual([{ id: 'all', name: 'Mailbox', parentId: null, messageCount: 5 }]);
    expect(mailbox.messageCount).toBe(5);
    expect(await idsIn(mailbox, 'all')).toEqual(['0', '1', '2', '3', '4']);
    expect((await mailbox.message('3')).folderId).toBe('all');
  });

  it('names the folder after the file', async () => {
    const file = new File([fixtureBytes('mbox/python-mailbox.mbox')], 'Old projects.mbox');
    const mailbox = await openMbox(file);
    expect(mailbox.folders[0].name).toBe('Old projects');
  });

  it('finds the messages Python finds, in LF files as in CRLF files', async () => {
    const mailbox = await openMbox(await fixture('mbox/python-mailbox.mbox'));

    for (const [index, entry] of oracle['python-mailbox'].entries()) {
      expect(await sourceHash(mailbox, String(index)), `message ${index}`).toBe(entry.sha256);
      await expectToMatchPython(mailbox, String(index), entry.message);
    }
  });

  it('splits messages that have no empty line in front of their separators', async () => {
    const mailbox = await openMbox(await fixture('mbox/no-blank-lines.mbox'));

    expect(mailbox.folders[0].messageCount).toBe(3);
    for (const [index, entry] of oracle['no-blank-lines'].entries()) {
      expect(await sourceHash(mailbox, String(index)), `message ${index}`).toBe(entry.sha256);
    }
    expect((await mailbox.list('all', 0, 10)).map((row) => row.subject)).toEqual([
      'Quarterly figures',
      'Re: Re: Site visit',
      'Unreadable date',
    ]);
  });

  it('does not take a body line that begins with "From " for a separator', async () => {
    const mailbox = await openMbox(
      new Blob([
        wire(
          'From sender@example.org Fri Mar  1 10:00:00 2024\n' +
            'Subject: One message\n' +
            '\n' +
            'A sentence, and on the next line\n' +
            'From there it simply goes on.\n' +
            '\n' +
            'From sender@example.org Fri Mar  1 11:00:00 2024\n' +
            'Subject: Another message\n' +
            '\n' +
            'Body.\n',
        ),
      ]),
    );

    expect((await mailbox.list('all', 0, 10)).map((row) => row.subject)).toEqual(['One message', 'Another message']);
    expect((await mailbox.message('0')).text).toBe('A sentence, and on the next line\nFrom there it simply goes on.\n');
  });

  it('reads a mailbox that starts with a byte-order mark and empty lines and ends without a line break', async () => {
    const mailbox = await openMbox(
      new Blob([
        new Uint8Array([0xef, 0xbb, 0xbf]),
        wire('\n\nFrom sender@example.org Fri Mar  1 10:00:00 2024\nSubject: Only one\n\nLast line'),
      ]),
    );

    expect((await mailbox.list('all', 0, 10)).map((row) => row.subject)).toEqual(['Only one']);
    // The parser ends the text of a message that stops mid-line with a line break; the source has none.
    expect((await mailbox.message('0')).text).toBe('Last line\n');
    expect(new TextDecoder().decode(await bytesOf((await mailbox.source('0')) ?? new Blob()))).toBe(
      'Subject: Only one\r\n\r\nLast line',
    );
  });

  it('puts messages without labels in a folder of their own when others have labels', async () => {
    const mailbox = await openMbox(
      new Blob([
        wire(
          'From 1@xxx Fri Mar 01 10:00:00 +0000 2024\n' +
            'X-Gmail-Labels: Inbox\n' +
            'Subject: Labelled\n' +
            '\n' +
            'Body.\n' +
            '\n' +
            'From 2@xxx Fri Mar 01 11:00:00 +0000 2024\n' +
            'Subject: Not labelled\n' +
            '\n' +
            'Body.\n',
        ),
      ]),
    );

    expect(mailbox.folders).toEqual([
      { id: 'label:Inbox', name: 'Inbox', parentId: null, messageCount: 1 },
      { id: 'unlabelled', name: 'No label', parentId: null, messageCount: 1 },
    ]);
    expect(mailbox.messageCount).toBe(2);
    expect((await mailbox.list('unlabelled', 0, 10)).map((row) => row.subject)).toEqual(['Not labelled']);
    expect((await mailbox.message('1')).folderId).toBe('unlabelled');
  });
});

describe('what cannot be opened', () => {
  it('rejects an empty file', async () => {
    expect(await rejection(openMbox(new Blob([])))).toMatchObject({ name: 'MboxError', code: 'empty' });
    expect(await rejection(openMbox(new Blob(['\n\n\r\n'])))).toMatchObject({ code: 'empty' });
  });

  it('rejects a file that is not an mbox', async () => {
    expect(await rejection(openMbox(await fixture('eml/plain-ascii.eml')))).toMatchObject({ code: 'not-mbox' });
    expect(await rejection(openMbox(new Blob([new Uint8Array([0x50, 0x4b, 3, 4, 0, 0, 0, 0])])))).toMatchObject({
      code: 'not-mbox',
    });
  });

  it('rejects ids that nothing answers to', async () => {
    const mailbox = await openMbox(await fixture('mbox/takeout.mbox'));

    expect(await rejection(mailbox.list('label:Nowhere', 0, 10))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.message('8'))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.message('1.5'))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.source('x'))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.attachment('1', '9'))).toMatchObject({ code: 'not-found' });
  });

  it('keeps a message no parser will take in the list and rejects when it is opened', async () => {
    const mailbox = await openMbox(
      new Blob([
        wire(
          'From 1@xxx Fri Mar 01 10:00:00 +0000 2024\n' +
            `Subject: Flood\n${'X-Flood: 1\n'.repeat(40_000)}\nBody.\n\n` +
            'From 2@xxx Fri Mar 01 11:00:00 +0000 2024\n' +
            'Subject: Fine\n\nBody.\n',
        ),
      ]),
    );

    expect((await mailbox.list('all', 0, 10)).map((row) => row.subject)).toEqual(['', 'Fine']);
    expect(await rejection(mailbox.message('0'))).toMatchObject({ code: 'damaged' });
    expect((await mailbox.message('1')).subject).toBe('Fine');
  });
});
