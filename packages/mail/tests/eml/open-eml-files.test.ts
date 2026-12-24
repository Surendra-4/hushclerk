import { describe, expect, it } from 'vitest';
import { EmlError, openEmlFiles } from '../../src/eml';
import { bytesOf, fixture, fixtureBytes, sha256, tracked, wire } from '../mime/support/files';

async function fixtureFile(name: string): Promise<{ name: string; blob: Blob }> {
  return { name: `${name}.eml`, blob: await fixture(`eml/${name}.eml`) };
}

function message(subject: string, body = 'Body.\n'): Uint8Array<ArrayBuffer> {
  return wire(`From: sender@example.org\nTo: reader@example.com\nSubject: ${subject}\n\n${body}`);
}

/** A message with more header lines than any parser accepts. */
function tooManyHeaders(): Uint8Array<ArrayBuffer> {
  return wire(`Subject: Flood\n${'X-Flood: 1\n'.repeat(40_000)}\nBody.\n`);
}

async function rejection(work: Promise<unknown>): Promise<EmlError> {
  const error = await work.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(EmlError);
  return error as EmlError;
}

describe('openEmlFiles', () => {
  it('opens each file as one message of a single folder, in the order given', async () => {
    const mailbox = await openEmlFiles([
      await fixtureFile('attachments'),
      await fixtureFile('plain-ascii'),
      await fixtureFile('alternative'),
    ]);

    expect(mailbox.format).toBe('eml');
    expect(mailbox.folders).toEqual([{ id: 'messages', name: 'Messages', parentId: null, messageCount: 3 }]);
    expect(mailbox.messageCount).toBe(3);

    const rows = await mailbox.list('messages', 0, 10);
    expect(rows.map((row) => [row.id, row.folderId, row.subject, row.attachmentCount])).toEqual([
      ['0', 'messages', 'Invoice and notes', 3],
      ['1', 'messages', 'Quarterly figures', 0],
      ['2', 'messages', 'Réunion d’équipe — jeudi', 0],
    ]);
    expect((await mailbox.message('2')).folderId).toBe('messages');
  });

  it('lists the range asked for and nothing past the end', async () => {
    const files = ['one', 'two', 'three', 'four', 'five'].map((name) => ({
      name: `${name}.eml`,
      blob: new Blob([message(name)]),
    }));
    const mailbox = await openEmlFiles(files);

    expect((await mailbox.list('messages', 1, 2)).map((row) => row.subject)).toEqual(['two', 'three']);
    expect((await mailbox.list('messages', 3, 10)).map((row) => row.id)).toEqual(['3', '4']);
    expect(await mailbox.list('messages', 5, 10)).toEqual([]);
    expect(await mailbox.list('messages', 0, 0)).toEqual([]);
  });

  it('gives the file back as the message source', async () => {
    const mailbox = await openEmlFiles([await fixtureFile('inline-images')]);
    const source = await mailbox.source('0');

    expect(source?.type).toBe('message/rfc822');
    expect(sha256(await bytesOf(source ?? new Blob()))).toBe(sha256(fixtureBytes('eml/inline-images.eml')));
  });

  it('reads over what some programs put in front of the headers', async () => {
    const plain = message('Wrapped');
    const withPreamble = new Blob([
      new Uint8Array([0xef, 0xbb, 0xbf]),
      wire('\n\nFrom sender@example.org Tue Mar  5 10:20:30 2024\n'),
      plain,
    ]);
    const mailbox = await openEmlFiles([{ name: 'wrapped.eml', blob: withPreamble }]);

    expect((await mailbox.message('0')).subject).toBe('Wrapped');
    expect((await mailbox.list('messages', 0, 1))[0].subject).toBe('Wrapped');
    expect(sha256(await bytesOf((await mailbox.source('0')) ?? new Blob()))).toBe(sha256(plain));
  });

  it('reads only the start of each file until a message is asked for', async () => {
    const reads: number[] = [];
    const large = new Blob([message('Large', `${'x'.repeat(76)}\n`.repeat(40_000))]);
    await openEmlFiles([{ name: 'large.eml', blob: tracked(large, reads) }]);

    expect(reads).toEqual([1024]);
  });

  it('rejects when no files are given', async () => {
    const error = await rejection(openEmlFiles([]));
    expect(error).toMatchObject({ name: 'EmlError', code: 'empty', fileName: null });
  });

  it('rejects an empty file, naming it', async () => {
    const error = await rejection(
      openEmlFiles([await fixtureFile('plain-ascii'), { name: 'nothing.eml', blob: new Blob([]) }]),
    );
    expect(error).toMatchObject({ code: 'empty', fileName: 'nothing.eml' });
  });

  it('rejects a file that is not a message, naming it', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
    const outlookMessage = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
    const prose = wire('Dear Ravi,\n\nthis is a letter, not a message file.\n');

    for (const [name, bytes] of [
      ['picture.eml', png],
      ['outlook.msg', outlookMessage],
      ['letter.txt', prose],
    ] as const) {
      const files = [await fixtureFile('plain-ascii'), { name, blob: new Blob([bytes]) }];
      expect(await rejection(openEmlFiles(files))).toMatchObject({ code: 'not-eml', fileName: name });
    }
  });

  it('rejects ids that nothing answers to', async () => {
    const mailbox = await openEmlFiles([await fixtureFile('attachments')]);

    expect(await rejection(mailbox.list('inbox', 0, 10))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.message('1'))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.message('first'))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.source('-1'))).toMatchObject({ code: 'not-found' });
    expect(await rejection(mailbox.attachment('0', '3'))).toMatchObject({ code: 'not-found' });
  });

  it('lists a message no parser will take under its file name, and rejects when it is opened', async () => {
    const mailbox = await openEmlFiles([
      { name: 'good.eml', blob: new Blob([message('Good')]) },
      { name: 'flood.eml', blob: new Blob([tooManyHeaders()]) },
    ]);

    const rows = await mailbox.list('messages', 0, 10);
    expect(rows.map((row) => row.subject)).toEqual(['Good', 'flood.eml']);
    expect(rows[1]).toMatchObject({ from: null, to: [], date: null, attachmentCount: 0 });

    const error = await rejection(mailbox.message('1'));
    expect(error).toMatchObject({ code: 'damaged', fileName: 'flood.eml' });
    expect((await mailbox.message('0')).subject).toBe('Good');
  });
});
