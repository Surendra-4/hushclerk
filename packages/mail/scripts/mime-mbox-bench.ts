/*
 * Measures how long indexing a multi-gigabyte mbox takes and how much memory it needs.
 * Run by hand, in two steps, so that writing the file is not counted against reading it:
 *
 *   npx tsx packages/mail/scripts/mime-mbox-bench.ts generate 6     writes packages/mail/.tmp/bench.mbox (6 GiB)
 *   node --expose-gc --import tsx packages/mail/scripts/mime-mbox-bench.ts open
 *   rm packages/mail/.tmp/bench.mbox
 *
 * The generated mailbox mimics a Google Takeout export: CRLF, Gmail labels on every message,
 * mostly small messages and some with attachments of up to a few megabytes. `generate 2 small`
 * leaves the attachments out: a couple of million short messages, to see what the index costs.
 */
import { createWriteStream, mkdirSync, openSync, readSync, statSync } from 'node:fs';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openMbox } from '../src/mbox';
import { RangeBlob } from '../tests/mbox/support/range-blob';

const path = join(dirname(fileURLToPath(import.meta.url)), '..', '.tmp', 'bench.mbox');

const LABELS = [
  'Inbox,Important,Opened,Category Personal',
  'Inbox,Unread,Category Updates',
  'Archived,Opened,Work/Invoices',
  'Sent,Opened',
  'Archived,Opened,Category Promotions',
  'Inbox,Starred,Opened,Work/Projects/2024',
  'Spam,Unread',
  'Archived,Opened,Family',
];

/** Attachment sizes in bytes, one per message in rotation: most mail is small. */
const ATTACHMENT_SIZES = [0, 0, 0, 0, 0, 0, 40_000, 0, 0, 0, 250_000, 0, 0, 0, 0, 3_000_000, 0, 0, 900_000, 0];

function base64Lines(size: number): string {
  const line = `${'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVo'.repeat(3).slice(0, 76)}\r\n`;
  return line.repeat(Math.ceil(size / line.length));
}

function message(number: number, withAttachments: boolean): string {
  const size = withAttachments ? ATTACHMENT_SIZES[number % ATTACHMENT_SIZES.length] : 0;
  const headers =
    `From 17${String(number).padStart(17, '0')}@xxx Fri Mar 01 10:00:00 +0000 2024\r\n` +
    'X-GM-THRID: 1790000000000000000\r\n' +
    `X-Gmail-Labels: ${LABELS[number % LABELS.length]}\r\n` +
    'Delivered-To: reader@example.com\r\n' +
    'Received: by 2002:a05:6402:1234:b0:56b:9a1c:d2e4 with SMTP id x1csp1234567edy;\r\n' +
    '        Fri, 1 Mar 2024 02:00:00 -0800 (PST)\r\n' +
    'Received: from mail.example.org (mail.example.org. [192.0.2.25])\r\n' +
    '        by mx.example.com with ESMTPS id d2e4-56b9a1c.12.2024.03.01.02.00.00\r\n' +
    '        for <reader@example.com>; Fri, 01 Mar 2024 02:00:00 -0800 (PST)\r\n' +
    `From: Sender ${number % 500} <sender${number % 500}@example.org>\r\n` +
    'To: Reader <reader@example.com>\r\n' +
    `Subject: Benchmark message ${number}\r\n` +
    'Date: Fri, 01 Mar 2024 10:00:00 +0000\r\n' +
    `Message-ID: <bench-${number}@example.org>\r\n` +
    'MIME-Version: 1.0\r\n';
  // Every third message has a line that an mbox writer quotes.
  const quoted = number % 3 === 1 ? '>From here on, a quoted line.\r\n' : '';
  const text =
    'Hello,\r\n\r\nthis is the body of a benchmark message, a few lines of text like most mail.\r\n' +
    `${quoted}\r\nRegards\r\n`;
  if (size === 0) return `${headers}Content-Type: text/plain; charset=utf-8\r\n\r\n${text}\r\n`;
  return (
    `${headers}Content-Type: multipart/mixed; boundary="bench-${number}"\r\n\r\n` +
    `--bench-${number}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n${text}` +
    `--bench-${number}\r\nContent-Type: application/pdf; name="file.pdf"\r\n` +
    'Content-Disposition: attachment; filename="file.pdf"\r\nContent-Transfer-Encoding: base64\r\n\r\n' +
    `${base64Lines(size)}--bench-${number}--\r\n\r\n`
  );
}

async function generate(gigabytes: number, withAttachments: boolean): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  const out = createWriteStream(path);
  const target = gigabytes * 1024 ** 3;
  let written = 0;
  let count = 0;
  while (written < target) {
    const chunk = Buffer.from(message(count++, withAttachments), 'latin1');
    written += chunk.length;
    if (!out.write(chunk)) await once(out, 'drain');
  }
  out.end();
  await once(out, 'finish');
  console.log(`${count} messages, ${(written / 1024 ** 3).toFixed(2)} GiB in ${path}`);
}

/** The file as a Blob that is read from disk on demand. Node's own file-backed Blob stops at 4 GiB. */
function fileBlob(): Blob {
  const descriptor = openSync(path, 'r');
  const read = (start: number, end: number): Uint8Array<ArrayBuffer> => {
    const bytes = new Uint8Array(end - start);
    readSync(descriptor, bytes, 0, bytes.length, start);
    return bytes;
  };
  return new RangeBlob(read, 0, statSync(path).size);
}

const megabytes = (bytes: number): string => `${(bytes / 1024 ** 2).toFixed(1)} MB`;

async function open(): Promise<void> {
  const file = fileBlob();
  globalThis.gc?.();
  const before = process.memoryUsage();
  let peakRss = before.rss;

  const started = performance.now();
  const mailbox = await openMbox(file, () => {
    peakRss = Math.max(peakRss, process.memoryUsage().rss);
  });
  const seconds = (performance.now() - started) / 1000;

  // Buffers are released a moment after the collection that found them unused.
  globalThis.gc?.();
  await new Promise((resolve) => setTimeout(resolve, 200));
  globalThis.gc?.();
  const after = process.memoryUsage();
  const arrays = after.arrayBuffers - before.arrayBuffers;
  const heap = after.heapUsed - before.heapUsed;

  const folders = mailbox.folders.map((folder) => `${folder.name} (${folder.messageCount})`);
  const perMessage = (arrays / mailbox.messageCount).toFixed(0);
  console.log(`file           ${(file.size / 1024 ** 3).toFixed(2)} GiB, ${mailbox.messageCount} messages`);
  console.log(`folders        ${folders.join(', ')}`);
  console.log(`indexing       ${seconds.toFixed(1)} s, ${megabytes(file.size / seconds)}/s`);
  console.log(`RSS            ${megabytes(before.rss)} before, ${megabytes(peakRss)} at its peak while indexing`);
  console.log(`process peak   ${megabytes(process.resourceUsage().maxRSS * 1024)}`);
  console.log(`index          ${megabytes(arrays)} in typed arrays (${perMessage} bytes a message)`);
  console.log(`heap           ${megabytes(heap)} more than before`);

  const listStarted = performance.now();
  const rows = await mailbox.list(mailbox.folders[0].id, 0, 50);
  console.log(`list of ${rows.length}     ${(performance.now() - listStarted).toFixed(0)} ms`);
  const lastRows = await mailbox.list(mailbox.folders[0].id, mailbox.folders[0].messageCount - 1, 1);
  const messageStarted = performance.now();
  // Message 0 of the folder has no quoted line; reading one that has would need a real Blob (see RangeBlob).
  const first = await mailbox.message(rows[0].id);
  console.log(`one message    ${(performance.now() - messageStarted).toFixed(0)} ms ("${first.subject}")`);
  console.log(`last row       "${lastRows[0].subject}", ${lastRows[0].attachmentCount} attachment(s)`);
}

const [command, size, kind] = process.argv.slice(2);
if (command === 'generate') await generate(Number(size ?? 6), kind !== 'small');
else if (command === 'open') await open();
else console.error('usage: mime-mbox-bench.ts generate <gigabytes> [small] | open');
