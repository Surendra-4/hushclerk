import type { PdfSetup } from '@odt/mail/export';
import { openZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import type { ExportOrder, OrderScope } from '../export-plan';
import { FakeMailbox } from '../testing/fake-mailbox';
import { runExport } from './run-export';
import type { ExportHooks } from './run-export';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

/** Three folders: five messages, two, and one that cannot be read beside one that can. */
function mailbox(): FakeMailbox {
  return new FakeMailbox([
    {
      name: 'Inbox',
      messages: ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo'].map((subject, number) => ({
        subject,
        attachments: number === 1 ? [{ fileName: 'scan.pdf', data: PDF }] : [],
      })),
    },
    { name: 'Sent', messages: [{ subject: 'Foxtrot' }, { subject: 'Golf' }] },
    { name: 'Drafts', messages: [{ subject: 'Hotel', damaged: true }, { subject: 'India' }] },
  ]);
}

function order(scope: OrderScope, changes: Partial<ExportOrder> = {}): ExportOrder {
  return { scope, format: 'eml', attachments: false, index: false, timeZone: 'UTC', limit: null, ...changes };
}

function hooks(changes: Partial<ExportHooks> = {}): ExportHooks {
  return {
    onProgress: () => {},
    signal: new AbortController().signal,
    checkpoint: () => Promise.resolve(),
    pdf: (): Promise<PdfSetup> => Promise.reject(new Error('No PDF was asked for')),
    ...changes,
  };
}

/** The names of the files in an export, without the report every export carries, in name order. */
async function filesOf(zip: Blob): Promise<string[]> {
  const names = (await openZip(zip)).entries.map((entry) => entry.name);
  expect(names).toContain('Export report.txt');
  return names.filter((name) => name !== 'Export report.txt').sort();
}

async function reportOf(zip: Blob): Promise<string> {
  return new TextDecoder().decode(await (await openZip(zip)).read('Export report.txt'));
}

/** File names start with the message's date and time; the tests name the messages by subject. */
const subjects = (names: string[]): string[] => names.map((name) => name.replace(/\d{4}-\d{2}-\d{2} \d{4} - /, ''));

describe('what an export covers', () => {
  it('takes the whole mailbox, folder by folder, and says what could not be read', async () => {
    const outcome = await runExport(mailbox(), order({ kind: 'all' }), hooks());
    expect(subjects(await filesOf(outcome.file))).toEqual([
      'Drafts/India.eml',
      'Inbox/Alpha.eml',
      'Inbox/Bravo.eml',
      'Inbox/Charlie.eml',
      'Inbox/Delta.eml',
      'Inbox/Echo.eml',
      'Sent/Foxtrot.eml',
      'Sent/Golf.eml',
    ]);
    expect(outcome).toMatchObject({ exported: 8, failed: 1 });
    expect(await reportOf(outcome.file)).toMatch(/Message: Drafts, .*"Hotel"[\s\S]*Reason: Message m7 cannot be read/);
  });

  it('takes one folder', async () => {
    const outcome = await runExport(mailbox(), order({ kind: 'folder', folderId: 'f1' }), hooks());
    expect(subjects(await filesOf(outcome.file))).toEqual(['Sent/Foxtrot.eml', 'Sent/Golf.eml']);
    expect(outcome).toMatchObject({ exported: 2, failed: 0 });
  });

  it('takes the messages that were ticked, each once, wherever they are', async () => {
    const outcome = await runExport(mailbox(), order({ kind: 'messages', ids: ['m6', 'm0', 'm6', 'm8'] }), hooks());
    expect(subjects(await filesOf(outcome.file))).toEqual(['Drafts/India.eml', 'Inbox/Alpha.eml', 'Sent/Golf.eml']);
    expect(outcome).toMatchObject({ exported: 3, failed: 0 });
  });

  it.each<[string, OrderScope, number, string[]]>([
    ['the first of a folder', { kind: 'folder', folderId: 'f0' }, 3, ['Inbox/Alpha.eml', 'Inbox/Bravo.eml', 'Inbox/Charlie.eml']],
    [
      'the first of the mailbox, running on into the next folder',
      { kind: 'all' },
      6,
      ['Inbox/Alpha.eml', 'Inbox/Bravo.eml', 'Inbox/Charlie.eml', 'Inbox/Delta.eml', 'Inbox/Echo.eml', 'Sent/Foxtrot.eml'],
    ],
    ['the first that were ticked', { kind: 'messages', ids: ['m6', 'm0', 'm8', 'm1'] }, 2, ['Inbox/Alpha.eml', 'Sent/Golf.eml']],
    ['everything, when there is less than the limit', { kind: 'folder', folderId: 'f1' }, 25, ['Sent/Foxtrot.eml', 'Sent/Golf.eml']],
  ])('stops at a limit: %s', async (_what, scope, limit, expected) => {
    const outcome = await runExport(mailbox(), order(scope, { limit }), hooks());
    expect(subjects(await filesOf(outcome.file))).toEqual(expected);
    expect(outcome.exported).toBe(expected.length);
  });

  it('writes one mbox file for each folder', async () => {
    const outcome = await runExport(mailbox(), order({ kind: 'all' }, { format: 'mbox' }), hooks());
    expect(await filesOf(outcome.file)).toEqual(['Drafts.mbox', 'Inbox.mbox', 'Sent.mbox']);
    expect(outcome).toMatchObject({ exported: 8, failed: 1 });
  });

  it('adds the spreadsheet when asked, and writes only the spreadsheet when that is the export', async () => {
    const withIndex = await runExport(mailbox(), order({ kind: 'folder', folderId: 'f1' }, { index: true }), hooks());
    expect(subjects(await filesOf(withIndex.file))).toEqual(['Index.xlsx', 'Sent/Foxtrot.eml', 'Sent/Golf.eml']);

    const only = await runExport(mailbox(), order({ kind: 'all' }, { format: 'index' }), hooks());
    expect(await filesOf(only.file)).toEqual(['Index.xlsx']);
    expect(only).toMatchObject({ exported: 8, failed: 1 });
  });

  it('writes only the attachments when they are the export, named after their messages', async () => {
    const outcome = await runExport(mailbox(), order({ kind: 'folder', folderId: 'f0' }, { format: 'attachments' }), hooks());
    expect(subjects(await filesOf(outcome.file))).toEqual(['Inbox/Bravo - scan.pdf']);
    expect(outcome).toMatchObject({ exported: 5, failed: 0 });
  });

  it('asks for the PDF fonts only when PDFs are to be written', async () => {
    let asked = 0;
    const fonts = (): Promise<PdfSetup> => {
      asked++;
      return Promise.reject(new Error('fonts are not here'));
    };
    await runExport(mailbox(), order({ kind: 'folder', folderId: 'f1' }), hooks({ pdf: fonts }));
    expect(asked).toBe(0);
    await expect(runExport(mailbox(), order({ kind: 'folder', folderId: 'f1' }, { format: 'pdf' }), hooks({ pdf: fonts }))).rejects.toThrow(
      'fonts are not here',
    );
    expect(asked).toBe(1);
  });

  it('reports each message as it is done and pauses before each one', async () => {
    const progress: [number, number, number][] = [];
    let pauses = 0;
    await runExport(
      mailbox(),
      order({ kind: 'folder', folderId: 'f2' }),
      hooks({
        onProgress: (done, total, failed) => progress.push([done, total, failed]),
        checkpoint: async () => {
          pauses++;
        },
      }),
    );
    expect(progress).toEqual([
      [1, 2, 1],
      [2, 2, 1],
    ]);
    // One before the folder is listed, and one before each of its two messages.
    expect(pauses).toBe(3);
  });

  it('stops when the export is cancelled', async () => {
    const controller = new AbortController();
    const stopAfterThree = hooks({
      signal: controller.signal,
      onProgress: (done) => {
        if (done === 3) controller.abort();
      },
    });
    const mail = mailbox();
    await expect(runExport(mail, order({ kind: 'all' }), stopAfterThree)).rejects.toMatchObject({
      name: 'MailToolError',
      code: 'stopped',
    });
    expect(mail.calls.filter((call) => call.startsWith('message'))).toHaveLength(3);
  });

  it('stops while it is still finding the first messages of a limited export', async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(runExport(mailbox(), order({ kind: 'all' }, { limit: 3 }), hooks({ signal: controller.signal }))).rejects.toMatchObject({
      code: 'stopped',
    });
  });
});
