import { createZip } from '@odt/zip';
import { describe, expect, it } from 'vitest';
import { OlmError, openOlm } from '../../src/olm/index';
import { bytesOf, fixture, folderRows, listAll, utf8 } from './support/helpers';
import { buildOlm, olmEntries } from './support/synthetic-olm';

/** The OlmError code a failed open was rejected with. */
async function openingFails(file: Blob): Promise<string> {
  const failure = await openOlm(file).then(
    () => new Error('the archive opened'),
    (error: unknown) => error,
  );
  if (!(failure instanceof OlmError)) throw failure;
  expect(failure.name).toBe('OlmError');
  return failure.code;
}

describe('files that are not Outlook for Mac archives', () => {
  it('rejects a file that is not a zip archive', async () => {
    expect(await openingFails(new Blob([]))).toBe('not-olm');
    expect(await openingFails(new Blob(['From: ada@example.com\r\nSubject: an .eml renamed\r\n\r\nHello']))).toBe(
      'not-olm',
    );
  });

  it('rejects a zip archive of something else', async () => {
    const docx = await createZip([
      { name: '[Content_Types].xml', data: utf8('<Types/>') },
      { name: 'word/document.xml', data: utf8('<w:document/>') },
    ]);
    expect(await openingFails(docx)).toBe('not-olm');
  });
});

describe('archives without mail', () => {
  it('rejects an export of contacts and calendars alone as holding no mail', async () => {
    expect(await openingFails(await createZip(olmEntries([])))).toBe('no-mail');
  });

  it('rejects an export whose messages directory is empty the same way', async () => {
    expect(await openingFails(await buildOlm([{ root: 'Local', folders: [] }]))).toBe('no-mail');
  });

  it('opens an export whose mail folders are all empty', async () => {
    const mailbox = await openOlm(
      await buildOlm([{ root: 'Local', folders: [{ path: 'Inbox' }, { path: 'Drafts' }] }]),
    );
    expect(folderRows(mailbox)).toEqual([
      ['On My Computer', null, 0],
      ['Drafts', 'On My Computer', 0],
      ['Inbox', 'On My Computer', 0],
    ]);
    expect(await listAll(mailbox, 'Inbox')).toEqual([]);
  });
});

describe('damaged archives', () => {
  it('rejects an archive that was cut short, wherever the cut is', async () => {
    const whole = await fixture('outlook-16.112-legacy.olm');
    for (const length of [whole.size - 1, whole.size - 4000, Math.floor(whole.size / 2), 600]) {
      expect(await openingFails(whole.slice(0, length)), `cut at ${length}`).toBe('damaged');
    }
  });

  it('keeps working around a message whose bytes are corrupt', async () => {
    const archive = await buildOlm([
      {
        root: 'Local',
        folders: [
          {
            path: 'Inbox',
            messages: [{ subject: 'intact' }, { subject: 'SOON-TO-BE-CORRUPT' }, { subject: 'also intact' }],
          },
        ],
      },
    ]);
    const bytes = await bytesOf(archive);
    const marker = utf8('SOON-TO-BE-CORRUPT');
    const at = bytes.findIndex((_, index) => marker.every((byte, offset) => bytes[index + offset] === byte));
    bytes[at] ^= 0x01;

    const mailbox = await openOlm(new Blob([bytes]));
    const summaries = await listAll(mailbox, 'Inbox');
    expect(summaries.map(({ subject }) => subject)).toEqual(['intact', '', 'also intact']);
    const failure = await mailbox.message(summaries[1].id).catch((error: unknown) => error);
    expect(failure).toMatchObject({ name: 'OlmError', code: 'damaged' });
    expect((await mailbox.message(summaries[2].id)).subject).toBe('also intact');
  });
});
