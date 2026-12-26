import { beforeAll, describe, expect, it } from 'vitest';
import { createZip, openZip, type ZipInput } from '../src/index';
import { bytesOf, tracked, utf8 } from './support';

const COUNT = 100_000;
const FOLDER = 'Accounts/user@example.com/Inbox/';

const nameOf = (index: number): string => `${FOLDER}folder-${index % 200}/message_${index}.xml`;
const contentOf = (index: number): string => `<email id="${index}"/>`;

/** A mailbox the way Outlook for Mac archives one: many small files, and a folder entry listed twice. */
function* mailbox(messages: number): Generator<ZipInput> {
  yield { name: FOLDER, data: new Uint8Array(0) };
  yield { name: FOLDER, data: new Uint8Array(0) };
  for (let index = 0; index < messages; index++) yield { name: nameOf(index), data: utf8(contentOf(index)) };
}

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/**
 * Processor time `work` takes, in milliseconds. Not the clock, which also counts the time spent waiting for
 * a processor on the shared build server. A busy neighbour still stretches it, up to threefold.
 */
async function processorTime(work: () => Promise<void>): Promise<number> {
  const before = process.cpuUsage();
  await work();
  const { user, system } = process.cpuUsage(before);
  return (user + system) / 1000;
}

describe(`an archive of ${COUNT} entries`, () => {
  let source: Blob;
  /** The same mailbox with a tenth of the messages. */
  let tenth: Blob;

  beforeAll(async () => {
    // Flat Blobs, like files picked in a browser.
    source = new Blob([await bytesOf(await createZip(mailbox(COUNT)))]);
    tenth = new Blob([await bytesOf(await createZip(mailbox(COUNT / 10)))]);
  }, 120_000);

  it('opens with two reads, of its tail and of its directory', async () => {
    const reads: number[] = [];
    const archive = await openZip(tracked(source, reads));
    expect(archive.entries).toHaveLength(COUNT + 2);
    expect(reads).toHaveLength(2);
  });

  it('opens at a cost that grows with the number of entries, and no faster', async () => {
    // As many entries are opened in one archive as in ten, right after one another, so a slow or a busy
    // machine weighs on both alike. The one costs 0.5 to 2.2 times what the ten do. Were every entry only
    // looked up in the list of them all, it would cost nearly six times. A neighbour that comes or goes half
    // way can spoil a turn, so there are up to three. The ceiling is a backstop, for a cost too high for
    // every entry alike: opening takes one to three seconds.
    const ceiling = 10_000;
    let whole = 0;
    let ratio = Infinity;
    for (let turn = 0; turn < 3 && ratio >= 3 && whole < ceiling; turn++) {
      const inTen = await processorTime(async () => {
        for (let part = 0; part < 10; part++) await openZip(tenth);
      });
      whole = await processorTime(async () => {
        await openZip(source);
      });
      ratio = whole / inTen;
    }
    expect(ratio).toBeLessThan(3);
    expect(whole).toBeLessThan(ceiling);
  }, 300_000);

  it('reads every entry by its entry object in a few seconds and a few dozen reads of the source', async () => {
    const reads: number[] = [];
    const archive = await openZip(tracked(source, reads));
    const messages = archive.entries.slice(2);
    reads.length = 0;
    const spent = await processorTime(async () => {
      for (const [index, entry] of messages.entries()) {
        if (text(await archive.read(entry)) !== contentOf(index)) throw new Error(`${entry.name} read back wrong`);
      }
    });
    expect(messages.map((entry) => entry.name).slice(65_533, 65_536)).toEqual([65_533, 65_534, 65_535].map(nameOf));
    expect(reads.length).toBeLessThan(30);
    expect(spent).toBeLessThan(5000);
  });

  it('is rewritten with a handful of reads, not one per entry', async () => {
    const reads: number[] = [];
    const archive = await openZip(tracked(source, reads));
    reads.length = 0;
    const result = await archive.rewrite(
      new Map([
        [nameOf(0), null],
        [nameOf(COUNT - 1), utf8('<email id="changed"/>')],
      ]),
    );
    expect(reads.length).toBeLessThan(100);

    const rewritten = await openZip(result);
    expect(rewritten.entries).toHaveLength(COUNT + 1);
    expect(rewritten.entries[2].name).toBe(nameOf(1));
    expect(text(await rewritten.read(nameOf(COUNT - 1)))).toBe('<email id="changed"/>');
    expect(text(await rewritten.read(nameOf(70_000)))).toBe(contentOf(70_000));
  });
});
