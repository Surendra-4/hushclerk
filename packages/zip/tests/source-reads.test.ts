import { beforeAll, describe, expect, it } from 'vitest';
import { createZip, openZip, type ZipArchive } from '../src/index';
import { bytesOf, fixture, manifest, noise, sha256, tracked, utf8 } from './support';

const megabyte = 1024 * 1024;
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** Opens `blob` and returns the archive with the sizes of the reads made after opening. */
async function opened(blob: Blob): Promise<{ archive: ZipArchive; reads: number[] }> {
  const reads: number[] = [];
  const archive = await openZip(tracked(blob, reads));
  reads.length = 0;
  return { archive, reads };
}

describe('how much of the source one read costs', () => {
  const prose = 'some text\n'.repeat(400_000);

  /** Small entries at both ends of a few megabytes of large ones. */
  async function mixedArchive(): Promise<Blob> {
    return createZip([
      { name: 'small-first.txt', data: utf8('first') },
      { name: 'prose.txt', data: utf8(prose), compress: true },
      { name: 'first.bin', data: noise(megabyte, 1) },
      { name: 'second.bin', data: noise(2 * megabyte, 2) },
      { name: 'small-last.txt', data: utf8('last') },
    ]);
  }

  it('opens an archive with a single read, of its tail', async () => {
    const reads: number[] = [];
    const source = tracked(await mixedArchive(), reads);
    const archive = await openZip(source);
    expect(archive.entries).toHaveLength(5);
    expect(source.size).toBeGreaterThan(3 * megabyte);
    expect(reads).toHaveLength(1);
    expect(reads[0]).toBeLessThan(70_000);
  });

  it('needs no further read for a small archive, which that tail holds whole', async () => {
    const reads: number[] = [];
    const archive = await openZip(tracked(await fixture('deflated.zip'), reads));
    for (const [index, entry] of archive.entries.entries()) {
      expect(sha256(await archive.read(entry)), entry.name).toBe(manifest['deflated.zip'].entries[index].sha256);
    }
    expect(reads).toHaveLength(1);
  });

  it('reads a large entry with one read, header and data together', async () => {
    const { archive, reads } = await opened(await mixedArchive());
    const second = await archive.read('second.bin');
    expect(sha256(second)).toBe(sha256(noise(2 * megabyte, 2)));
    expect(second.byteLength).toBe(second.buffer.byteLength);
    expect(reads).toHaveLength(1);
    expect(reads[0]).toBeGreaterThanOrEqual(2 * megabyte);
    expect(reads[0]).toBeLessThan(2 * megabyte + 1000);
  });

  it('reads a small entry without taking in its large neighbour', async () => {
    const { archive, reads } = await opened(await mixedArchive());
    // The last entry lies in the tail that opening the archive read.
    expect(text(await archive.read('small-last.txt'))).toBe('last');
    expect(reads).toEqual([]);

    expect(text(await archive.read('small-first.txt'))).toBe('first');
    // One window: the entry and the short one after it, each a 30-byte header, its name and its
    // data. It stops where the megabyte of first.bin begins.
    const proseStored = archive.get('prose.txt')?.compressedSize ?? 0;
    expect(reads).toEqual([30 + 'small-first.txt'.length + 5 + 30 + 'prose.txt'.length + proseStored]);
    expect(proseStored).toBeLessThan(64 * 1024);
  });

  it('hands out a stored entry as a slice of the source, reading only its header', async () => {
    const { archive, reads } = await opened(await mixedArchive());
    const blob = await archive.blob('second.bin', 'application/octet-stream');
    expect(reads).toEqual([30]);
    expect(blob.size).toBe(2 * megabyte);
    expect(blob.type).toBe('application/octet-stream');
    expect(sha256(await bytesOf(blob))).toBe(sha256(noise(2 * megabyte, 2)));
  });

  it('inflates a large entry to a Blob from its header and one pass over its data', async () => {
    const { archive, reads } = await opened(await mixedArchive());
    const blob = await archive.blob('prose.txt', 'text/plain');
    expect(reads).toEqual([30, archive.get('prose.txt')?.compressedSize]);
    expect(blob.size).toBe(prose.length);
    expect(blob.type).toBe('text/plain');
    expect(await blob.text()).toBe(prose);
  });
});

describe('how much of the source a pass over many small entries costs', () => {
  const COUNT = 20_000;
  const content = (index: number): string => `<message id="${index}">${'lorem ipsum '.repeat(1 + (index % 40))}</message>`;

  /** A few megabytes of small entries, half of them deflated. */
  let mailbox: Blob;
  beforeAll(async () => {
    mailbox = await createZip(
      Array.from({ length: COUNT }, (_, index) => ({
        name: `messages/${index}.xml`,
        data: utf8(content(index)),
        compress: index % 2 === 0,
      })),
    );
  }, 120_000);

  async function expectWholeMailbox(read: (archive: ZipArchive) => Promise<string[]>): Promise<void> {
    const { archive, reads } = await opened(new Blob([mailbox]));
    const texts = await read(archive);
    expect(texts).toHaveLength(COUNT);
    expect(texts.every((value, index) => value === content(index))).toBe(true);
    // Each window is twice the last: 256 KB, 512 KB, 1 MB, 2 MB, then 4 MB at a time.
    expect(reads.length).toBeLessThanOrEqual(6);
    expect(Math.max(...reads)).toBeLessThanOrEqual(4 * megabyte);
  }

  it('takes a handful of reads when the entries are read one after another', async () => {
    await expectWholeMailbox(async (archive) => {
      const texts: string[] = [];
      for (const entry of archive.entries) texts.push(text(await archive.read(entry)));
      return texts;
    });
  });

  it('takes as few when all the reads are started at once', async () => {
    await expectWholeMailbox((archive) =>
      Promise.all(archive.entries.map(async (entry) => text(await archive.read(entry)))),
    );
  });

  it('takes as few when sixteen readers work through the entries side by side', async () => {
    await expectWholeMailbox(async (archive) => {
      const texts = new Array<string>(COUNT);
      let next = 0;
      const worker = async (): Promise<void> => {
        for (let index = next++; index < COUNT; index = next++) {
          texts[index] = text(await archive.read(archive.entries[index]));
        }
      };
      await Promise.all(Array.from({ length: 16 }, worker));
      return texts;
    });
  });

  it('still reads entries correctly out of order', async () => {
    const { archive } = await opened(new Blob([mailbox]));
    for (const index of [COUNT - 1, COUNT - 2, 12_000, 11_999, 3, 0, 19_000]) {
      expect(text(await archive.read(archive.entries[index]))).toBe(content(index));
    }
    const scattered = [5, 15_000, 17, 9_000, COUNT - 1, 0];
    const together = await Promise.all(scattered.map(async (index) => text(await archive.read(archive.entries[index]))));
    expect(together).toEqual(scattered.map(content));
  });
});
