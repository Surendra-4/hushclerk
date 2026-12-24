import { describe, expect, it } from 'vitest';
import { createZip, crc32, openZip, type ZipInput } from '../src/index';
import {
  bytesOf,
  expectToolsAccept,
  hasOtherTools,
  noise,
  oracle,
  saveScratch,
  sha256,
  sum,
  tracked,
  utf8,
} from './support';

const prose = utf8('Dear colleague, please find the figures attached.\n'.repeat(500));
const picture = noise(50_000, 21);
// Over a megabyte, where inputs stop being copied and the platform's compressor takes over.
const report = utf8('Row 17: the quarterly total is unchanged from last year.\n'.repeat(22_000));
const scan = noise(1_200_000, 22);

/** One of everything createZip accepts, small and large. */
function sampleInputs(): ZipInput[] {
  return [
    { name: 'letter.txt', data: prose, compress: true, modified: new Date(2024, 1, 29, 23, 59, 58) },
    { name: 'images/', data: new Uint8Array(0), modified: new Date(2200, 5, 1, 10, 0, 0) },
    { name: 'images/photo.jpg', data: picture, modified: new Date(1975, 6, 4, 12, 0, 0) },
    { name: 'blob-stored.bin', data: new Blob([picture]), modified: new Date(2026, 0, 2, 3, 4, 7) },
    { name: 'blob-deflated.txt', data: new Blob([prose]), compress: true, modified: new Date(2026, 0, 2, 3, 4, 8) },
    { name: 'empty.txt', data: new Uint8Array(0), compress: true, modified: new Date(2026, 0, 2, 3, 4, 10) },
    { name: 'empty-blob.txt', data: new Blob([]), compress: true, modified: new Date(2026, 0, 2, 3, 4, 12) },
    { name: 'Überweisung/收据 €.txt', data: utf8('zahlung'), modified: new Date(2026, 0, 2, 3, 4, 14) },
    { name: 'large/report.txt', data: report, compress: true, modified: new Date(2026, 0, 2, 3, 4, 16) },
    { name: 'large/scan.bin', data: scan, modified: new Date(2026, 0, 2, 3, 4, 18) },
    { name: 'large/report-blob.txt', data: new Blob([report]), compress: true, modified: new Date(2026, 0, 2, 3, 4, 20) },
    { name: 'large/scan-blob.bin', data: new Blob([scan]), modified: new Date(2026, 0, 2, 3, 4, 22) },
  ];
}

/**
 * What the sample's timestamps come back as: DOS time runs from 1980 to 2107 (the folder's 2200 and
 * the photo's 1975 are clamped) and keeps even seconds (3:04:07 becomes 3:04:06).
 */
const SAMPLE_TIMES = [
  [2024, 2, 29, 23, 59, 58],
  [2107, 12, 31, 23, 59, 58],
  [1980, 1, 1, 0, 0, 0],
  [2026, 1, 2, 3, 4, 6],
  [2026, 1, 2, 3, 4, 8],
  [2026, 1, 2, 3, 4, 10],
  [2026, 1, 2, 3, 4, 12],
  [2026, 1, 2, 3, 4, 14],
  [2026, 1, 2, 3, 4, 16],
  [2026, 1, 2, 3, 4, 18],
  [2026, 1, 2, 3, 4, 20],
  [2026, 1, 2, 3, 4, 22],
];

describe('createZip', () => {
  it('writes an archive that openZip reads back in full', async () => {
    const inputs = sampleInputs();
    const zip = await createZip(inputs);
    expect(zip.type).toBe('application/zip');

    const archive = await openZip(zip);
    expect(archive.entries.map((entry) => entry.name)).toEqual(inputs.map((input) => input.name));
    for (const [index, entry] of archive.entries.entries()) {
      const input = inputs[index];
      const content = input.data instanceof Blob ? await bytesOf(input.data) : input.data;
      expect(entry.size, entry.name).toBe(content.length);
      expect(entry.crc32, entry.name).toBe(crc32(content));
      expect(entry.method, entry.name).toBe(input.compress === true && content.length > 0 ? 8 : 0);
      expect(entry.isDirectory, entry.name).toBe(input.name.endsWith('/'));
      expect(entry.encrypted, entry.name).toBe(false);
      expect(sha256(await archive.read(entry)), entry.name).toBe(sha256(content));
    }
    expect(archive.entries.map((entry) => entry.modified)).toEqual(
      SAMPLE_TIMES.map(([year, month, day, hour, minute, second]) => new Date(year, month - 1, day, hour, minute, second)),
    );
    for (const name of ['letter.txt', 'blob-deflated.txt', 'large/report.txt', 'large/report-blob.txt']) {
      const entry = archive.get(name);
      expect(entry?.compressedSize, name).toBeLessThan((entry?.size ?? 0) / 10);
    }
  });

  it('dates entries with the current time unless told otherwise', async () => {
    const before = Date.now();
    const archive = await openZip(await createZip([{ name: 'now.txt', data: utf8('now') }]));
    const modified = archive.entries[0].modified.getTime();
    expect(modified).toBeGreaterThanOrEqual(before - 2000);
    expect(modified).toBeLessThanOrEqual(Date.now());
  });

  it('takes inputs from an async generator, one at a time, and reports each', async () => {
    const events: string[] = [];
    async function* produce(): AsyncGenerator<ZipInput> {
      for (const name of ['a.txt', 'b.txt', 'c.txt']) {
        events.push(`make ${name}`);
        yield { name, data: utf8(name) };
      }
    }
    const zip = await createZip(produce(), { onEntry: (count) => events.push(`added ${count}`) });
    expect(events).toEqual(['make a.txt', 'added 1', 'make b.txt', 'added 2', 'make c.txt', 'added 3']);
    expect((await openZip(zip)).entries.map((entry) => entry.name)).toEqual(['a.txt', 'b.txt', 'c.txt']);
  });

  it.each([
    ['small stored', 4, false],
    ['small deflated', 4, true],
    ['large stored', 1_500_000, false],
    ['large deflated', 1_500_000, true],
  ])('takes over %s byte inputs at once, so a producer may reuse its buffer', async (_label, size, compress) => {
    const scratch = new Uint8Array(size);
    function* produce(): Generator<ZipInput> {
      for (let index = 0; index < 4; index++) {
        scratch.fill(65 + index);
        yield { name: `${index}.txt`, data: scratch, compress };
      }
    }
    const archive = await openZip(await createZip(produce()));
    for (const [index, entry] of archive.entries.entries()) {
      const bytes = await archive.read(entry);
      expect(bytes).toHaveLength(size);
      expect(bytes.every((byte) => byte === 65 + index)).toBe(true);
    }
  });

  it('checksums a large stored Blob in bounded pieces and makes it part of the result unread', async () => {
    const megabyte = 1024 * 1024;
    const content = noise(9 * megabyte, 77);
    const reads: number[] = [];
    const zip = await createZip([{ name: 'large.bin', data: tracked(new Blob([content]), reads) }]);
    expect(sum(reads)).toBe(content.length);
    expect(Math.max(...reads)).toBeLessThanOrEqual(4 * megabyte);

    const archive = await openZip(zip);
    expect(archive.entries[0]).toMatchObject({ size: content.length, compressedSize: content.length, method: 0 });
    expect(archive.entries[0].crc32).toBe(crc32(content));
    expect(sha256(await bytesOf(await archive.blob('large.bin')))).toBe(sha256(content));
  });

  it('deflates a large Blob in one pass over it, a bounded piece at a time', async () => {
    const megabyte = 1024 * 1024;
    const content = new Uint8Array(report.length * 8);
    for (let copy = 0; copy < 8; copy++) content.set(report, copy * report.length);
    const reads: number[] = [];
    const zip = await createZip([{ name: 'report.txt', data: tracked(new Blob([content]), reads), compress: true }]);
    expect(sum(reads)).toBe(content.length);
    expect(Math.max(...reads)).toBeLessThanOrEqual(4 * megabyte);

    const archive = await openZip(zip);
    expect(archive.entries[0]).toMatchObject({ size: content.length, method: 8, crc32: crc32(content) });
    expect(archive.entries[0].compressedSize).toBeLessThan(content.length / 20);
    expect(sha256(await bytesOf(await archive.blob('report.txt')))).toBe(sha256(content));
  });

  it('refuses a name too long for the format', async () => {
    await expect(createZip([{ name: 'x'.repeat(70_000), data: utf8('x') }])).rejects.toBeInstanceOf(RangeError);
  });

  it.skipIf(!hasOtherTools)('writes an archive that Python and unzip accept and extract identically', async () => {
    const inputs = sampleInputs();
    const path = await saveScratch('created.zip', await createZip(inputs));
    expectToolsAccept(path);

    const listing = oracle(path);
    expect(listing.entries.map((entry) => entry.name)).toEqual(inputs.map((input) => input.name));
    for (const [index, entry] of listing.entries.entries()) {
      const input = inputs[index];
      const content = input.data instanceof Blob ? await bytesOf(input.data) : input.data;
      expect(entry.sha256, entry.name).toBe(sha256(content));
      expect(entry.size, entry.name).toBe(content.length);
      // UTF-8 names, declared by flag bit 11, and nothing else: no data descriptor, no encryption.
      expect(entry.flags, entry.name).toBe(0x800);
      // The local header carries the real CRC and sizes, and no extra field.
      expect(entry.local, entry.name).toMatchObject({
        signature: 0x04034b50,
        flags: 0x800,
        crc32: entry.crc32,
        compressedSize: entry.compressedSize,
        size: entry.size,
        method: entry.method,
        extra: '',
      });
      expect(entry.extra, entry.name).toBe('');
      expect(entry.versionNeeded, entry.name).toBe(20);
    }
    expect(listing.entries.map((entry) => entry.modified)).toEqual(SAMPLE_TIMES);
    // MS-DOS host, with the directory attribute on the folder only.
    expect(listing.entries.map((entry) => entry.madeBySystem)).toEqual(inputs.map(() => 0));
    expect(listing.entries.map((entry) => entry.externalAttributes)).toEqual(
      inputs.map((input) => (input.name.endsWith('/') ? 0x10 : 0)),
    );
    expect(listing.comment).toBe('');
  });
});
