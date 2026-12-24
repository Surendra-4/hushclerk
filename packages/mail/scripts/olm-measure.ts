/**
 * Opens an Outlook for Mac archive the way the site does, from a file-backed Blob, and reports
 * how long opening, paging, reading and a pass over every message take, and what they leave in
 * memory. Made for the archive olm-generate.ts builds, but any .olm will do.
 *
 *   node --expose-gc --import tsx packages/mail/scripts/olm-measure.ts [archive=packages/mail/.tmp/olm-large.olm]
 *
 * With --expose-gc the memory figures are taken after a collection, so they show what is kept.
 */
import { open } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openOlm } from '../src/olm/index';
import { FileBlob } from './olm-file-blob';

const megabyte = 1024 * 1024;
const PAGE = 100;

const path = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..', '.tmp', 'olm-large.olm');

const megabytes = (bytes: number) => `${(bytes / megabyte).toFixed(0)} MB`;

/** Resident memory and heap in use now, and the most the process has ever held. */
function memory(): string {
  globalThis.gc?.();
  const { rss, heapUsed } = process.memoryUsage();
  // maxRSS is in kilobytes.
  const peak = process.resourceUsage().maxRSS * 1024;
  return `rss ${megabytes(rss)}, heap ${megabytes(heapUsed)}, peak rss ${megabytes(peak)}`;
}

async function timed<T>(label: string, run: () => Promise<T>): Promise<T> {
  const started = performance.now();
  const result = await run();
  console.log(`${label}: ${(performance.now() - started).toFixed(0)} ms (${memory()})`);
  return result;
}

const handle = await open(path, 'r');
const file = new FileBlob(handle, 0, (await handle.stat()).size);
console.log(`${path}: ${(file.size / (1024 * megabyte)).toFixed(2)} GB (${memory()})`);

const mailbox = await timed('open', () => openOlm(file));
const messages = mailbox.folders.reduce((total, folder) => total + folder.messageCount, 0);
const largest = mailbox.folders.reduce((a, b) => (b.messageCount > a.messageCount ? b : a));
console.log(`${mailbox.folders.length} folders, ${messages} messages, largest folder ${largest.messageCount}`);

const [first] = await timed(`first page of ${PAGE}`, () => mailbox.list(largest.id, 0, PAGE));
await timed(`a page of ${PAGE} from the middle`, () =>
  mailbox.list(largest.id, Math.floor(largest.messageCount / 2), PAGE),
);
await timed('the first page again', () => mailbox.list(largest.id, 0, PAGE));
if (first !== undefined) await timed('one message', () => mailbox.message(first.id));

let listed = 0;
let withAttachments: string | undefined;
await timed('every summary of every folder', async () => {
  for (const folder of mailbox.folders) {
    for (let offset = 0; offset < folder.messageCount; offset += PAGE) {
      const page = await mailbox.list(folder.id, offset, PAGE);
      listed += page.length;
      withAttachments ??= page.find(({ attachmentCount }) => attachmentCount > 0)?.id;
    }
  }
});
console.log(`${listed} summaries listed`);

if (withAttachments !== undefined) {
  const id = withAttachments;
  const { attachments } = await timed('a message with an attachment', () => mailbox.message(id));
  const blob = await timed('its attachment, as a Blob', () => mailbox.attachment(id, attachments[0].id));
  let bytes = 0;
  await timed('reading that attachment through', async () => {
    for await (const chunk of blob.stream()) bytes += chunk.length;
  });
  console.log(`attachment of ${attachments[0].size} bytes, ${bytes} read`);
}
await handle.close();
