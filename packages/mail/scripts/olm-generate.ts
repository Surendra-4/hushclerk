/**
 * Builds a large synthetic Outlook for Mac archive at packages/mail/.tmp/olm-large.olm, for
 * olm-measure.ts to open: several accounts, tens of thousands of messages, and enough stored
 * attachments to pass 4 GB, where zip offsets no longer fit 32 bits.
 *
 * Attachments are slices of one file of random bytes, and messages are made and written one at
 * a time, so building the archive needs far less memory than its size.
 *
 *   npx tsx packages/mail/scripts/olm-generate.ts [messages=40000] [gigabytes of attachments=4.5]
 */
import { randomFillSync } from 'node:crypto';
import { closeSync, mkdirSync, openAsBlob, openSync, rmSync, writeSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createZip } from '@odt/zip';
import { olmEntries } from '../tests/olm/support/synthetic-olm';
import type { SyntheticAttachment, SyntheticMessage, SyntheticStore } from '../tests/olm/support/synthetic-olm';

const megabyte = 1024 * 1024;
const messageCount = Number(process.argv[2] ?? 40_000);
const attachmentBytes = Number(process.argv[3] ?? 4.5) * 1024 * megabyte;

const scratch = join(dirname(fileURLToPath(import.meta.url)), '..', '.tmp');
const noisePath = join(scratch, 'olm-noise.bin');
const archivePath = join(scratch, 'olm-large.olm');

/** Each folder with its share of a store's messages; an inbox is far larger than the rest. */
const FOLDERS: readonly (readonly [path: string, share: number])[] = [
  ['Inbox', 30],
  ['Inbox/Projects', 0],
  ['Inbox/Projects/2023', 4],
  ['Inbox/Projects/2024', 5],
  ['Inbox/Rechnungen und Verträge', 3],
  ['Sent Items', 12],
  ['Archive', 14],
  ['Archive/Клиенты', 2],
  ['Deleted Items', 4],
  ['Drafts', 1],
  ['Junk Email', 2],
  ['Outbox', 0],
];
const STORES = [
  'Accounts/amara.osei@example.com',
  'Accounts/support@example.org',
  'Accounts/j.nowak@example.net',
  'Local',
];
const PEOPLE = ['Amara Osei', 'Jan Nowak', 'Lucía Fernández', 'Kenji Watanabe', 'Priya Raman', 'Olivier Dubois'];
const WORDS = 'invoice schedule contract review budget quarterly update meeting draft proposal renewal report'.split(
  ' ',
);

/** Every so many messages, one carries an attachment. */
const ATTACHMENT_EVERY = 40;

/** Mulberry32, seeded: the same archive on every run. */
let state = 20241224;
function random(): number {
  state = (state + 0x6d2b79f5) | 0;
  let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
  return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
}

function pick<T>(items: readonly T[]): T {
  return items[Math.floor(random() * items.length)];
}

function person(): { name: string; address: string } {
  const name = pick(PEOPLE);
  return { name, address: `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com` };
}

function message(serial: number, noise: Blob, attachmentSize: number): SyntheticMessage {
  const subject = `${pick(WORDS)} ${pick(WORDS)} ${serial}`;
  const paragraphs = Array.from({ length: 2 + Math.floor(random() * 9) }, () =>
    Array.from({ length: 20 }, () => pick(WORDS)).join(' '),
  );
  const sent = new Date(Date.UTC(2015, 0, 1) + serial * 4_321_000).toISOString().slice(0, 19);
  const attachments: SyntheticAttachment[] = [];
  if (attachmentSize > 0) {
    const start = Math.floor(random() * (noise.size - attachmentSize));
    attachments.push({
      name: `scan-${serial}.pdf`,
      contentType: 'application/pdf',
      data: noise.slice(start, start + attachmentSize),
    });
  }
  return {
    subject,
    from: person(),
    to: [person(), person()],
    cc: random() < 0.3 ? [person()] : undefined,
    sent,
    received: sent,
    html: `<html><body><h1>${subject}</h1>${paragraphs.map((text) => `<p>${text}</p>`).join('\r\n')}</body></html>`,
    attachments,
  };
}

function stores(noise: Blob): SyntheticStore[] {
  const shares = STORES.length * FOLDERS.reduce((total, [, share]) => total + share, 0);
  const meanSize = attachmentBytes / Math.max(1, Math.floor(messageCount / ATTACHMENT_EVERY));
  let serial = 0;
  function* messages(count: number): Generator<SyntheticMessage> {
    for (let made = 0; made < count; made++) {
      serial += 1;
      const size = serial % ATTACHMENT_EVERY === 0 ? Math.floor(meanSize * (0.2 + 1.6 * random())) : 0;
      yield message(serial, noise, Math.min(size, noise.size - 1));
    }
  }
  return STORES.map((root) => ({
    root,
    folders: FOLDERS.map(([path, share]) => ({
      path,
      messages: messages(Math.round((messageCount * share) / shares)),
    })),
  }));
}

mkdirSync(scratch, { recursive: true });
const chunk = new Uint8Array(16 * megabyte);
const noiseFile = openSync(noisePath, 'w');
for (let written = 0; written < 64 * megabyte; written += chunk.length) writeSync(noiseFile, randomFillSync(chunk));
closeSync(noiseFile);

const started = performance.now();
let entries = 0;
const archive = await createZip(olmEntries(stores(await openAsBlob(noisePath))), {
  onEntry: (count) => {
    entries = count;
  },
});
// Streamed, not sliced: slicing a Blob past 4 GiB aborts Node 22, whose slice takes 32-bit offsets.
const output = openSync(archivePath, 'w');
const reader = archive.stream().getReader();
for (let piece = await reader.read(); !piece.done; piece = await reader.read()) {
  writeSync(output, piece.value);
}
closeSync(output);
rmSync(noisePath);

const seconds = ((performance.now() - started) / 1000).toFixed(1);
const gigabytes = (archive.size / (1024 * megabyte)).toFixed(2);
console.log(`${archivePath}: ${gigabytes} GB in ${entries} entries, written in ${seconds} s`);
