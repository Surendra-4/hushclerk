import { createZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import type { OpenProgress } from '../../src/model';
import { openOlm } from '../../src/olm/index';
import { folderAt, folderRows, listAll, utf8 } from './support/helpers';
import { buildOlm, messageXml, olmEntries } from './support/synthetic-olm';

const subjects = (...list: string[]) => list.map((subject) => ({ subject }));

describe('the folder tree', () => {
  it('has one top-level folder for each account and one for "On My Computer", accounts first', async () => {
    const mailbox = await openOlm(
      await buildOlm([
        {
          root: 'Local',
          folders: [{ path: 'Sent Items' }, { path: 'Inbox', messages: subjects('local') }, { path: 'Drafts' }],
        },
        {
          root: 'Accounts/zoe@example.org',
          folders: [{ path: 'Inbox', messages: subjects('z1', 'z2') }],
        },
        {
          root: 'Accounts/adam@example.com',
          folders: [
            { path: 'Sent Items', messages: subjects('a1') },
            { path: 'Inbox', messages: subjects('a2', 'a3', 'a4') },
            { path: 'Inbox/Projects/2024', messages: subjects('a5') },
            { path: 'Inbox/Projects/2023' },
          ],
        },
      ]),
    );
    expect(folderRows(mailbox)).toEqual([
      ['adam@example.com', null, 0],
      ['Inbox', 'adam@example.com', 3],
      // A folder that holds only other folders is still a folder, with no messages of its own.
      ['Projects', 'Inbox', 0],
      ['2023', 'Projects', 0],
      ['2024', 'Projects', 1],
      ['Sent Items', 'adam@example.com', 1],
      ['zoe@example.org', null, 0],
      ['Inbox', 'zoe@example.org', 2],
      ['On My Computer', null, 0],
      ['Drafts', 'On My Computer', 0],
      ['Inbox', 'On My Computer', 1],
      ['Sent Items', 'On My Computer', 0],
    ]);
  });

  it('gives every folder its position as id, so equal names in different accounts stay apart', async () => {
    const mailbox = await openOlm(
      await buildOlm([
        { root: 'Local', folders: [{ path: 'Inbox', messages: subjects('local') }] },
        { root: 'Accounts/adam@example.com', folders: [{ path: 'Inbox', messages: subjects('adam') }] },
      ]),
    );
    expect(mailbox.folders.map(({ id, name, parentId }) => [id, name, parentId])).toEqual([
      ['0', 'adam@example.com', null],
      ['1', 'Inbox', '0'],
      ['2', 'On My Computer', null],
      ['3', 'Inbox', '2'],
    ]);
    const [adam] = await mailbox.list('1', 0, 10);
    const [local] = await mailbox.list('3', 0, 10);
    expect([adam.subject, adam.folderId]).toEqual(['adam', '1']);
    expect([local.subject, local.folderId]).toEqual(['local', '3']);
    expect(adam.id).not.toBe(local.id);
  });

  it('lists siblings by name, numbers in numeric order, whatever order the archive has them in', async () => {
    const mailbox = await openOlm(
      await buildOlm([
        {
          root: 'Local',
          folders: ['zebra', 'Folder 10', 'Ärger', 'folder 9', 'Alpha', "'Sent"].map((path) => ({ path })),
        },
      ]),
    );
    expect(mailbox.folders.map(({ name }) => name)).toEqual([
      'On My Computer',
      "'Sent",
      'Alpha',
      'Ärger',
      'folder 9',
      'Folder 10',
      'zebra',
    ]);
  });

  it('leaves out contacts, calendars, tasks and notes, and the attachment directories', async () => {
    const mailbox = await openOlm(
      await buildOlm([
        {
          root: 'Local',
          folders: [
            {
              path: 'Inbox',
              messages: [
                { subject: 'one', attachments: [{ name: 'a.txt', contentType: 'text/plain', data: utf8('a') }] },
              ],
            },
          ],
        },
        { root: 'Accounts/adam@example.com', folders: [{ path: 'Inbox' }] },
      ]),
    );
    expect(folderRows(mailbox)).toEqual([
      ['adam@example.com', null, 0],
      ['Inbox', 'adam@example.com', 0],
      ['On My Computer', null, 0],
      ['Inbox', 'On My Computer', 1],
    ]);
  });

  it('shows composed names for folders the archive stores decomposed', async () => {
    const decomposed = 'Événements à venir'.normalize('NFD');
    const mailbox = await openOlm(
      await buildOlm([{ root: 'Local', folders: [{ path: decomposed, messages: subjects('été') }] }]),
    );
    const [, folder] = mailbox.folders;
    expect(folder.name).toBe('Événements à venir'.normalize('NFC'));
    expect(folder.name).not.toBe(decomposed);
    expect((await mailbox.list(folder.id, 0, 10)).map(({ subject }) => subject)).toEqual(['été']);
  });

  it('counts messages past the five digits of the file names, and lists them in stored order', async () => {
    const inbox = 'Local/com.microsoft.__Messages/Inbox';
    const numbers = [99998, 99999, 100000, 100001];
    const mailbox = await openOlm(
      await createZip([
        { name: `${inbox}/`, data: utf8('') },
        ...numbers.map((number) => ({
          name: `${inbox}/message_${number}.xml`,
          data: utf8(messageXml({ subject: `number ${number}` })),
        })),
      ]),
    );
    expect(folderAt(mailbox, 'Inbox').messageCount).toBe(4);
    const summaries = await listAll(mailbox, 'Inbox');
    expect(summaries.map(({ subject }) => subject)).toEqual(numbers.map((number) => `number ${number}`));
    // A message's id is its file's position among the archive's entries.
    expect(summaries.map(({ id }) => id)).toEqual(['1', '2', '3', '4']);
  });

  it('reads an archive that was unpacked and zipped again by Finder', async () => {
    const original = [...olmEntries([{ root: 'Local', folders: [{ path: 'Inbox', messages: subjects('kept') }] }])];
    const rezipped = original.flatMap((entry) => [
      // Finder deflates what Outlook had stored.
      { ...entry, name: `Outlook for Mac Archive/${entry.name}`, compress: true },
      // Finder adds an AppleDouble file for each file that has extended attributes.
      ...(entry.name.endsWith('/')
        ? []
        : [
            {
              name: `__MACOSX/Outlook for Mac Archive/${entry.name.replace(/([^/]+)$/, '._$1')}`,
              data: utf8('\0\x05\x16\x07'),
            },
          ]),
    ]);
    const mailbox = await openOlm(await createZip(rezipped));
    expect(folderRows(mailbox)).toEqual([
      ['On My Computer', null, 0],
      ['Inbox', 'On My Computer', 1],
    ]);
    expect((await listAll(mailbox, 'Inbox')).map(({ subject }) => subject)).toEqual(['kept']);
  });
});

describe('opening', () => {
  it('reports progress in archive entries, ending at the total', async () => {
    const messages = Array.from({ length: 9000 }, (_, index) => ({ subject: `message ${index}` }));
    const archive = await buildOlm([{ root: 'Local', folders: [{ path: 'Inbox', messages }] }]);
    const progress: OpenProgress[] = [];
    const mailbox = await openOlm(archive, (step) => progress.push(step));
    expect(folderAt(mailbox, 'Inbox').messageCount).toBe(9000);

    const total = progress[0].total;
    expect(total).toBeGreaterThan(9000);
    expect(progress.every((step) => step.total === total)).toBe(true);
    expect(progress.map(({ done }) => done)).toEqual([0, 8192, total]);
  }, 120_000);
});
