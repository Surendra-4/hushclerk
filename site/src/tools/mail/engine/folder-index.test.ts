import { describe, expect, it } from 'vitest';
import { FakeMailbox } from '../testing/fake-mailbox';
import type { FakeMessage } from '../testing/fake-mailbox';
import { FolderIndex } from './folder-index';

const ada = { name: 'Ada Osei', address: 'ada@northwind.example' };
const jan = { name: 'Jan Nowak', address: 'jan@contoso.example' };

const INBOX: FakeMessage[] = [
  { subject: 'Invoice 104', from: ada },
  { subject: 'Lunch on Friday', from: jan },
  { subject: 'RE: invoice 104', from: jan },
  { subject: 'No sender', from: null },
  { subject: 'Budget', from: { name: '', address: 'INVOICES@northwind.example' } },
];

function mailbox(): FakeMailbox {
  return new FakeMailbox([
    { name: 'Inbox', messages: INBOX },
    { name: 'Sent', messages: [{ subject: 'Invoice 105', from: ada }] },
    { name: 'Archive', messages: Array.from({ length: 450 }, (_, number) => ({ subject: `Report ${number}` })) },
  ]);
}

describe('FolderIndex', () => {
  it('finds messages by what their subject or their sender contains, whatever the capitals', async () => {
    const mail = mailbox();
    const index = new FolderIndex(mail);
    const [inbox] = mail.folders;

    expect([...(await index.matches(inbox, 'invoice'))]).toEqual([0, 2, 4]);
    expect([...(await index.matches(inbox, '  NOWAK '))]).toEqual([1, 2]);
    expect([...(await index.matches(inbox, 'northwind.example'))]).toEqual([0, 4]);
    expect([...(await index.matches(inbox, 'nothing like this'))]).toEqual([]);
    expect([...(await index.matches(inbox, ''))]).toEqual([0, 1, 2, 3, 4]);
    // A search does not run from the end of the sender into the start of the subject.
    expect([...(await index.matches(inbox, 'example invoice'))]).toEqual([]);
  });

  it('lists the ids of what it finds, and of the whole folder for a blank search', async () => {
    const mail = mailbox();
    const index = new FolderIndex(mail);
    expect(await index.ids(mail.folders[0], 'invoice')).toEqual(['m0', 'm2', 'm4']);
    expect(await index.ids(mail.folders[0], '')).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
  });

  it('reads a folder once, a stretch at a time and in order, however many questions follow', async () => {
    const mail = mailbox();
    const index = new FolderIndex(mail);
    const archive = mail.folders[2];
    const progress: [number, number][] = [];

    await index.matches(archive, 'report 4', { onProgress: (done, total) => progress.push([done, total]) });
    await index.matches(archive, 'report 44');
    await index.ids(archive, '');

    expect(mail.calls).toEqual(['list f2 0 200', 'list f2 200 200', 'list f2 400 200']);
    expect(progress).toEqual([
      [200, 450],
      [400, 450],
      [450, 450],
    ]);
  });

  it('answers questions asked while a folder is still being read from the same reading', async () => {
    const mail = mailbox();
    const index = new FolderIndex(mail);
    const [first, second] = await Promise.all([index.matches(mail.folders[2], 'report 1'), index.ids(mail.folders[2], 'report 449')]);
    expect(first).toHaveLength(111);
    expect(second).toEqual(['m455']);
    expect(mail.calls).toHaveLength(3);
  });

  it('keeps the folder asked about last, and reads another when it is asked about', async () => {
    const mail = mailbox();
    const index = new FolderIndex(mail);
    await index.matches(mail.folders[0], 'invoice');
    expect(await index.ids(mail.folders[1], 'invoice')).toEqual(['m5']);
    await index.matches(mail.folders[0], 'invoice');
    expect(mail.calls).toEqual(['list f0 0 200', 'list f1 0 200', 'list f0 0 200']);
  });

  it('stops reading when told to, rejects whoever was waiting, and starts again for the next question', async () => {
    const mail = mailbox();
    const index = new FolderIndex(mail);
    let pauses = 0;
    const stopAfterFirstStretch = async (): Promise<void> => {
      if (pauses++ === 1) index.stop();
    };

    await expect(index.matches(mail.folders[2], 'report', { checkpoint: stopAfterFirstStretch })).rejects.toMatchObject({
      name: 'MailToolError',
      code: 'stopped',
    });
    expect(mail.calls).toEqual(['list f2 0 200']);

    expect(await index.matches(mail.folders[2], 'report 44')).toHaveLength(11);
  });

  it('gives up a reading when another folder is asked about before it is done', async () => {
    const mail = mailbox();
    const index = new FolderIndex(mail);
    const archive = index.matches(mail.folders[2], 'report');
    const inbox = index.matches(mail.folders[0], 'invoice');
    await expect(archive).rejects.toMatchObject({ code: 'stopped' });
    expect([...(await inbox)]).toEqual([0, 2, 4]);
  });
});
