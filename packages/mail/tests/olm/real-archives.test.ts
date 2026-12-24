import { spawnSync } from 'node:child_process';
import { existsSync, openAsBlob } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { MailAddress } from '../../src/model';
import { openOlm } from '../../src/olm/index';
import { bytesOf, fixture, folderRows, listAll, packageRoot, sha256, sum } from './support/helpers';

describe('an archive exported by Outlook 16.112 for Mac', () => {
  // Ids are positions: the message file is the archive's entry 22, its folder the sixth listed.
  const id = '22';

  it('lists the folders of the local store, named in the language of the Mac', async () => {
    const mailbox = await openOlm(await fixture('outlook-16.112-legacy.olm'));
    expect(mailbox.format).toBe('olm');
    expect(folderRows(mailbox)).toEqual([
      ['On My Computer', null, 0],
      ['Elementy usunięte', 'On My Computer', 0],
      ['Elementy wysłane', 'On My Computer', 0],
      ['OfficeIMO native Outlook validation PST', 'On My Computer', 0],
      ['Deleted Items', 'OfficeIMO native Outlook validation PST', 0],
      ['OfficeIMO Mail', 'OfficeIMO native Outlook validation PST', 1],
      ['Skrzynka nadawcza', 'On My Computer', 0],
      ['Skrzynka odbiorcza', 'On My Computer', 0],
      ['Wersje robocze', 'On My Computer', 0],
      ['Wiadomości-śmieci', 'On My Computer', 0],
    ]);
  });

  it('reads the message: addresses, UTC time, HTML body and attachments with their real sizes', async () => {
    const mailbox = await openOlm(await fixture('outlook-16.112-legacy.olm'));
    const summary = {
      id,
      folderId: '5',
      subject: 'OfficeIMO validation — Zażółć 日本語',
      from: { name: '', address: 'synthetic@example.test' },
      to: [{ name: '', address: 'recipient@example.test' }],
      date: new Date('2026-10-03T07:29:07Z'),
      attachmentCount: 2,
    };
    expect(await listAll(mailbox, 'OfficeIMO Mail')).toEqual([summary]);
    expect(await mailbox.message(id)).toEqual({
      ...summary,
      cc: [],
      bcc: [],
      replyTo: [],
      messageId: '<0E6A6136-1050-4252-91CC-3280DB8783C4@example.test>',
      inReplyTo: null,
      references: [],
      text: null,
      html:
        '<html><body><h2>OfficeIMO macOS</h2><p>Zażółć 日本語</p><img src="cid:synthetic-pixel"/>' +
        '<p>Offline synthetic message.</p></body></html>',
      attachments: [
        // The message states these sizes as 9,4E1 and 5,7E1: what the files take encoded for transfer.
        {
          id: '0',
          fileName: 'pixel.png',
          contentType: 'image/png',
          size: 68,
          inline: true,
          contentId: 'synthetic-pixel',
        },
        { id: '1', fileName: 'zażółć.txt', contentType: 'text/plain', size: 42, inline: false, contentId: null },
      ],
    });
  });

  it('returns the attachments as they were before Outlook imported the message', async () => {
    const mailbox = await openOlm(await fixture('outlook-16.112-legacy.olm'));
    const pixel = await mailbox.attachment(id, '0');
    const note = await mailbox.attachment(id, '1');
    expect(pixel.type).toBe('image/png');
    expect(note.type).toBe('text/plain');
    expect(await note.text()).toBe('Synthetic attachment: Zażółć 日本語');
    // The hashes OfficeIMO recorded for the two files it attached to the original message.
    expect(sha256(await bytesOf(pixel))).toBe('a31bc9e0d54f843f4a3c088c88f7542e3ca553a0d9f2ec5956bb1e3ae23621d5');
    expect(sha256(await bytesOf(note))).toBe('3d5b3a5d3cbfe3b002f15d1b73331b9ab4f528831c9631cc09e41e032d8ceb2f');
  });

  it('has no message source to give', async () => {
    const mailbox = await openOlm(await fixture('outlook-16.112-legacy.olm'));
    expect(await mailbox.source(id)).toBeNull();
  });
});

interface OracleAddress {
  name: string | null;
  address: string | null;
}

interface OracleMessage {
  /** Position of the message file among the archive's entries: the id the reader gives it. */
  index: number;
  path: string;
  subject: string | null;
  from: OracleAddress[];
  sender: OracleAddress[];
  to: OracleAddress[];
  cc: OracleAddress[];
  bcc: OracleAddress[];
  sent: string | null;
  received: string | null;
  messageId: string | null;
  hasHtml: string | null;
  bodiesMatch: boolean;
  bodySha256: string | null;
  attachments: {
    name: string | null;
    contentType: string | null;
    contentId: string | null;
    size: number | null;
    sha256: string | null;
  }[];
}

/** What Python's zipfile and expat make of an archive, by message id: see olm-oracle.py. */
function oracle(path: string): Map<string, OracleMessage> {
  const run = spawnSync('python3', [join(packageRoot, 'tests', 'olm', 'olm-oracle.py'), path], {
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  });
  if (run.status !== 0) throw new Error(`olm-oracle.py failed on ${path}: ${run.stderr}`);
  const messages = JSON.parse(run.stdout) as OracleMessage[];
  return new Map(messages.map((message) => [String(message.index), message]));
}

/** A header value as the reader gives it: on one line, each run of white space a single space. */
function oneLine(stored: string | null): string {
  return (stored ?? '').replace(/\s+/g, ' ').trim();
}

/** The reader tidies names, so they are held to the address and to coming out of the stored name. */
function expectAddresses(got: readonly MailAddress[], stored: readonly OracleAddress[], where: string): void {
  expect(
    got.map(({ address }) => address),
    where,
  ).toEqual(stored.map(({ address }) => address ?? ''));
  for (const [index, { name }] of got.entries()) {
    expect(oneLine(stored[index].name), where).toContain(name);
  }
}

const hasPython = spawnSync('python3', ['--version'], { stdio: 'ignore' }).status === 0;

describe.each([
  { file: 'outlook_example.olm', messages: 7, withHtml: 7, attachments: 9 },
  { file: 'bill_rapp.olm', messages: 483, withHtml: 0, attachments: 59 },
])('$file, exported by Outlook 2016 for Mac (scripts/olm-corpus.sh)', (expected) => {
  const path = join(packageRoot, 'corpus', 'olm', expected.file);

  it.skipIf(!existsSync(path) || !hasPython)(
    'agrees with an independent reading of every message',
    async () => {
      const stored = oracle(path);
      const mailbox = await openOlm(await openAsBlob(path));
      expect(sum(mailbox.folders.map(({ messageCount }) => messageCount))).toBe(expected.messages);
      expect(stored.size).toBe(expected.messages);

      let withHtml = 0;
      let attachments = 0;
      for (const folder of mailbox.folders) {
        for (const summary of await mailbox.list(folder.id, 0, folder.messageCount)) {
          const want = stored.get(summary.id);
          if (want === undefined) throw new Error(`the oracle has no message ${summary.id}`);
          const got = await mailbox.message(summary.id);
          const { folderId, subject, from, to, date, attachmentCount } = got;
          const id = want.path;
          expect(summary, id).toEqual({ id: got.id, folderId, subject, from, to, date, attachmentCount });

          // The folder that lists the message is the one its file sits in.
          expect(folderId, id).toBe(folder.id);
          expect(id.split('/').at(-2)?.normalize('NFC'), id).toBe(folder.name);
          expect(subject, id).toBe(oneLine(want.subject));
          expectAddresses(from === null ? [] : [from], [...want.from, ...want.sender].slice(0, 1), id);
          expectAddresses(to, want.to, id);
          expectAddresses(got.cc, want.cc, id);
          expectAddresses(got.bcc, want.bcc, id);
          const time = want.sent ?? want.received;
          expect(date, id).toEqual(time === null ? null : new Date(`${time}Z`));
          expect(got.messageId, id).toBe(want.messageId === null ? null : `<${want.messageId}>`);
          expect(attachmentCount, id).toBe(want.attachments.length);

          // Outlook 2016 writes the same body into both elements; the flag says what it is.
          expect(want.bodiesMatch, id).toBe(true);
          const body = want.hasHtml === '1E0' ? got.html : got.text;
          expect(want.hasHtml === '1E0' ? got.text : got.html, id).toBeNull();
          expect(body === null ? null : sha256(body), id).toBe(want.bodySha256);
          if (got.html !== null) withHtml += 1;

          expect(got.attachments.length, id).toBe(want.attachments.length);
          for (const [index, attachment] of got.attachments.entries()) {
            const file = want.attachments[index];
            const { fileName, contentType, size, contentId } = attachment;
            expect({ fileName, contentType, size, contentId }, id).toEqual({
              fileName: file.name,
              contentType: file.contentType,
              size: file.size,
              contentId: file.contentId,
            });
            expect(sha256(await bytesOf(await mailbox.attachment(got.id, attachment.id))), id).toBe(file.sha256);
            attachments += 1;
          }
        }
      }
      expect({ withHtml, attachments }).toEqual({ withHtml: expected.withHtml, attachments: expected.attachments });
    },
    120_000,
  );
});
