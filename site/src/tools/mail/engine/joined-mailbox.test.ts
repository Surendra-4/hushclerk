import { describe, expect, it } from 'vitest';
import { FakeMailbox } from '../testing/fake-mailbox';
import { joinMailboxes, mergeMessageLists } from './joined-mailbox';

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

function work(): FakeMailbox {
  return new FakeMailbox([
    { name: 'Inbox', messages: [{ subject: 'Budget' }, { subject: 'Minutes', attachments: [{ fileName: 'minutes.pdf', data: PDF }] }] },
    { name: 'Projects', parent: 0, messages: [{ subject: 'Kick-off' }] },
  ]);
}

function home(): FakeMailbox {
  return new FakeMailbox([{ name: 'Mailbox', messages: [{ subject: 'Holiday' }, { subject: 'Recipe' }] }], 'mbox');
}

describe('several files joined into one mailbox', () => {
  const joined = () => joinMailboxes([{ name: 'work', mailbox: work() }, { name: 'home', mailbox: home() }]);

  it('gives each file a top-level folder named after it, and lets a file of one folder be that folder', () => {
    const mailbox = joined();
    expect(mailbox.format).toBe('olm');
    expect(mailbox.messageCount).toBe(5);
    expect(mailbox.folders).toEqual([
      { id: 'file:0', name: 'work', parentId: null, messageCount: 0 },
      { id: '0:f0', name: 'Inbox', parentId: 'file:0', messageCount: 2 },
      { id: '0:f1', name: 'Projects', parentId: '0:f0', messageCount: 1 },
      { id: '1:f0', name: 'home', parentId: null, messageCount: 2 },
    ]);
  });

  it('lists, opens and reads attachments through ids that name the file', async () => {
    const mailbox = joined();
    expect((await mailbox.list('0:f0', 1, 5)).map((row) => [row.id, row.folderId, row.subject])).toEqual([
      ['0:m1', '0:f0', 'Minutes'],
    ]);
    expect((await mailbox.list('1:f0', 0, 5)).map((row) => row.id)).toEqual(['1:m0', '1:m1']);
    expect(await mailbox.list('file:0', 0, 5)).toEqual([]);

    expect(await mailbox.message('0:m2')).toMatchObject({ id: '0:m2', folderId: '0:f1', subject: 'Kick-off' });
    expect(await mailbox.message('1:m1')).toMatchObject({ id: '1:m1', folderId: '1:f0', subject: 'Recipe' });
    expect(new Uint8Array(await (await mailbox.attachment('0:m1', '0')).arrayBuffer())).toEqual(PDF);
    expect(await mailbox.source('1:m0')).toBeNull();
  });

  it.each([
    ['a folder of no file', (mailbox: ReturnType<typeof joined>) => mailbox.list('7:f0', 0, 1)],
    ['an id that names no file', (mailbox: ReturnType<typeof joined>) => mailbox.list('f0', 0, 1)],
    ['a message of no file', (mailbox: ReturnType<typeof joined>) => mailbox.message('7:m0')],
    ['a message id without a file', (mailbox: ReturnType<typeof joined>) => mailbox.attachment('m0', '0')],
  ])('rejects %s as not found', async (_what, ask) => {
    await expect(ask(joined())).rejects.toMatchObject({ name: 'MailToolError', code: 'not-found' });
  });
});

describe('message lists merged into one', () => {
  const first = () => new FakeMailbox([{ name: 'Messages', messages: [{ subject: 'A' }, { subject: 'B' }, { subject: 'C' }] }], 'msg');
  const second = () => new FakeMailbox([{ name: 'Messages', messages: [{ subject: 'D' }, { subject: 'E' }] }], 'eml');
  const merged = () => mergeMessageLists([first(), second()]);

  it('is one folder that holds the messages of the first list, then those of the second', async () => {
    const mailbox = merged();
    expect(mailbox.folders).toEqual([{ id: 'messages', name: 'Messages', parentId: null, messageCount: 5 }]);
    expect(mailbox.messageCount).toBe(5);
    expect((await mailbox.list('messages', 0, 100)).map((row) => [row.id, row.folderId, row.subject])).toEqual([
      ['0:m0', 'messages', 'A'],
      ['0:m1', 'messages', 'B'],
      ['0:m2', 'messages', 'C'],
      ['1:m0', 'messages', 'D'],
      ['1:m1', 'messages', 'E'],
    ]);
  });

  it('lists a range that runs from one list into the next, asking each list only for its part', async () => {
    const lists = [first(), second()];
    const mailbox = mergeMessageLists(lists);
    expect((await mailbox.list('messages', 2, 2)).map((row) => row.subject)).toEqual(['C', 'D']);
    expect(lists.map((list) => list.calls)).toEqual([['list f0 2 1'], ['list f0 0 1']]);
    expect((await mailbox.list('messages', 4, 10)).map((row) => row.subject)).toEqual(['E']);
    expect(await mailbox.list('messages', 5, 10)).toEqual([]);
  });

  it('opens a message from whichever list holds it', async () => {
    expect(await merged().message('1:m1')).toMatchObject({ id: '1:m1', folderId: 'messages', subject: 'E' });
  });
});
