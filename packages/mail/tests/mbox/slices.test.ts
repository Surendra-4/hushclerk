import { describe, expect, it } from 'vitest';
import { openMbox } from '../../src/mbox';
import type { Mailbox } from '../../src/model';
import { bytesOf, indexOfBytes, sha256, tracked } from '../mime/support/files';
import { RangeBlob, type RangeReader } from './support/range-blob';

/*
 * The reader takes a file in slices of 4 MiB. These mailboxes are built so that what it looks for
 * (a separator, a header, a boundary, a quoted line) lies across the seam between two slices.
 */
const SLICE = 4 * 1024 * 1024;

const encoder = new TextEncoder();

function bytes(text: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(text);
}

const BASE64_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Lines of 76 characters, like base64 text: `size` bytes in all. The seed makes one filler differ from another. */
function filler(size: number, seed: number): string {
  const line = `${(BASE64_ALPHABET.slice(seed % 64) + BASE64_ALPHABET + BASE64_ALPHABET).slice(0, 76)}\r\n`;
  return `${line.repeat(Math.ceil(size / line.length)).slice(0, size - 2)}\r\n`;
}

/** A labelled message with a text part that begins with "From " and one attachment of `size` bytes of text. */
function withAttachment(subject: string, size: number, seed: number): string {
  return (
    `Subject: ${subject}\r\n` +
    'X-Gmail-Labels: Inbox\r\n' +
    'MIME-Version: 1.0\r\n' +
    `Content-Type: multipart/mixed; boundary="seam-${seed}"\r\n` +
    '\r\n' +
    `--seam-${seed}\r\n` +
    'Content-Type: text/plain\r\n' +
    '\r\n' +
    `From the top of ${subject}.\r\n` +
    `--seam-${seed}\r\n` +
    'Content-Type: application/octet-stream; name="filler.bin"\r\n' +
    'Content-Transfer-Encoding: base64\r\n' +
    '\r\n' +
    filler(size, seed) +
    `--seam-${seed}--\r\n`
  );
}

/**
 * Stores messages the way Google Takeout does: a separator, the message with its "From " lines
 * quoted, an empty line.
 */
function mailboxOf(messages: string[]): Uint8Array<ArrayBuffer> {
  return bytes(
    messages
      .map((message, index) => {
        const quoted = message.replace(/^(>*From )/gm, '>$1');
        return `From ${index}@xxx Fri Mar 01 10:00:00 +0000 2024\r\n${quoted}\r\n`;
      })
      .join(''),
  );
}

/** What follows the labels in the second message of a seam test, and in no other message. */
const SECOND_MESSAGE_HEADERS = 'MIME-Version: 1.0\r\nContent-Type: multipart/mixed; boundary="seam-7"';

async function expectOriginals(mailbox: Mailbox, messages: string[]): Promise<void> {
  for (const [index, message] of messages.entries()) {
    const source = await bytesOf((await mailbox.source(String(index))) ?? new Blob());
    expect(sha256(source), `message ${index}`).toBe(sha256(bytes(message)));
  }
}

describe('a mailbox larger than the slices it is read in', () => {
  it('finds every message, and never reads more than a slice at a time', async () => {
    // 40 messages of about 300 KB: two seams, each somewhere inside an attachment.
    const messages = Array.from({ length: 40 }, (_, index) => withAttachment(`Message ${index}`, 300_000, index + 1));
    const stored = mailboxOf(messages);
    expect(stored.length).toBeGreaterThan(2 * SLICE);

    const reads: number[] = [];
    const mailbox = await openMbox(tracked(new Blob([stored]), reads));
    expect(Math.max(...reads)).toBeLessThanOrEqual(SLICE);

    expect(mailbox.folders).toEqual([{ id: 'label:Inbox', name: 'Inbox', parentId: null, messageCount: 40 }]);
    expect(mailbox.messageCount).toBe(40);
    const rows = await mailbox.list('label:Inbox', 0, 100);
    expect(rows.map((row) => row.subject)).toEqual(messages.map((_, index) => `Message ${index}`));
    expect(rows.every((row) => row.attachmentCount === 1)).toBe(true);
    await expectOriginals(mailbox, messages);
  });

  it.each([
    ['a separator', 'From 1@xxx', 4],
    ['the empty line in front of a separator', '\r\n\r\nFrom 1@xxx', 3],
    ['a header', 'Subject: Second', 4],
    ['the labels', `X-Gmail-Labels: Inbox\r\n${SECOND_MESSAGE_HEADERS}`, 10],
    ['a boundary', '--seam-7\r\nContent-Type: application', 3],
    ['a quoted "From " line', '>From the top of Second', 2],
  ])('reads %s that lies across a seam', async (_what, marker, bytesBeforeSeam) => {
    const second = withAttachment('Second', 2_000, 7);
    const first = (padding: number) => withAttachment('First', 1_000 + padding, 3);
    // Pad the first message until `marker`, which is in the second, starts just before the seam.
    const unpadded = indexOfBytes(mailboxOf([first(0), second]), bytes(marker));
    const messages = [first(SLICE - bytesBeforeSeam - unpadded), second];
    const stored = mailboxOf(messages);
    expect(indexOfBytes(stored, bytes(marker))).toBe(SLICE - bytesBeforeSeam);

    const mailbox = await openMbox(new Blob([stored]));
    expect(mailbox.folders).toEqual([{ id: 'label:Inbox', name: 'Inbox', parentId: null, messageCount: 2 }]);
    const rows = await mailbox.list('label:Inbox', 0, 10);
    expect(rows.map((row) => [row.subject, row.attachmentCount])).toEqual([
      ['First', 1],
      ['Second', 1],
    ]);
    await expectOriginals(mailbox, messages);
    expect((await mailbox.message('1')).text).toBe('From the top of Second.');
  });

  it('keeps its place past 4 GiB', async () => {
    // A mailbox of 4.5 GiB that exists only as a rule: two small messages, and between them one
    // whose body is a single line of 4.5 GiB.
    const head = bytes(
      'From 0@xxx Fri Mar 01 10:00:00 +0000 2024\r\nSubject: Before\r\n\r\nBody.\r\n\r\n' +
        'From 1@xxx Fri Mar 01 10:30:00 +0000 2024\r\nSubject: Endless\r\n\r\n',
    );
    const after = 'Subject: After\r\n\r\nPast four gigabytes.\r\n';
    const tail = bytes(`\r\n\r\nFrom 2@xxx Fri Mar 01 11:00:00 +0000 2024\r\n${after}`);
    const fillerSize = 4.5 * 2 ** 30;
    const filler = new Uint8Array(SLICE).fill(0x78);
    const read: RangeReader = (start, end) => {
      // Whole slices of the long line all look the same, so they share one buffer.
      if (start >= head.length && end <= head.length + fillerSize && end - start === SLICE) return filler;
      return Uint8Array.from({ length: end - start }, (_, index) => {
        const at = start + index;
        if (at < head.length) return head[at];
        return at < head.length + fillerSize ? 0x78 : tail[at - head.length - fillerSize];
      });
    };
    const size = head.length + fillerSize + tail.length;

    const mailbox = await openMbox(new RangeBlob(read, 0, size));

    expect(mailbox.messageCount).toBe(3);
    expect((await mailbox.list('all', 0, 10)).map((row) => row.subject)).toEqual(['Before', 'Endless', 'After']);
    expect((await mailbox.source('1'))?.size).toBe('Subject: Endless\r\n\r\n'.length + fillerSize + 2);
    const last = await bytesOf((await mailbox.source('2')) ?? new Blob());
    expect(new TextDecoder().decode(last)).toBe(after);
    expect((await mailbox.message('2')).text).toBe('Past four gigabytes.\n');
    // More than a thousand slices to look through: seconds on a busy machine.
  }, 120_000);

  it('reads past a line that is longer than a slice', async () => {
    const messages = [
      `Subject: One endless line\r\n\r\n${'x'.repeat(SLICE + 1000)}\r\n`,
      'Subject: After it\r\n\r\nBody.\r\n',
    ];
    const mailbox = await openMbox(new Blob([mailboxOf(messages)]));

    expect((await mailbox.list('all', 0, 10)).map((row) => row.subject)).toEqual(['One endless line', 'After it']);
    await expectOriginals(mailbox, messages);
    expect((await mailbox.message('1')).text).toBe('Body.\n');
  });
});
