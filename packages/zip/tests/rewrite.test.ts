import { describe, expect, it } from 'vitest';
import { createZip, openZip, ZipError } from '../src/index';
import {
  bytesOf,
  expectToolsAccept,
  fixture,
  fixturePath,
  hasOtherTools,
  noise,
  oracle,
  saveScratch,
  sha256,
  tracked,
  utf8,
} from './support';

const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

/** A rewrite whose new parts are big enough to go through the platform's compressor. */
async function rewriteWithLargeParts(): Promise<{ result: Blob; sheet: Uint8Array }> {
  const sheet = utf8('<row><c t="s"><v>42</v></c><c><v>1200.50</v></c></row>\n'.repeat(60_000));
  const archive = await openZip(await fixture('deflated.zip'));
  const result = await archive.rewrite(
    new Map([
      ['readme.txt', sheet],
      ['added/sheet.xml', sheet],
    ]),
  );
  return { result, sheet };
}

describe('rewrite', () => {
  it('replaces, removes and adds entries, and leaves the rest as they were', async () => {
    const archive = await openZip(await fixture('deflated.zip'));
    const started = Date.now();
    const result = await archive.rewrite(
      new Map([
        ['data/bytes.bin', utf8('replaced '.repeat(100))],
        ['empty.txt', null],
        ['added/new.txt', utf8('brand new '.repeat(100))],
        ['never-existed.txt', null],
        ['added/empty.txt', new Uint8Array(0)],
      ]),
    );
    const rewritten = await openZip(result);

    expect(rewritten.entries.map((entry) => entry.name)).toEqual([
      'readme.txt',
      'data/bytes.bin',
      'data/noise.bin',
      'folder/',
      'folder/nested/words.txt',
      'added/new.txt',
      'added/empty.txt',
    ]);
    for (const name of ['readme.txt', 'data/noise.bin', 'folder/', 'folder/nested/words.txt']) {
      expect(rewritten.get(name), name).toEqual(archive.get(name));
      expect(sha256(await rewritten.read(name)), name).toBe(sha256(await archive.read(name)));
    }

    // A replaced entry keeps its timestamp and stays deflated.
    expect(text(await rewritten.read('data/bytes.bin'))).toBe('replaced '.repeat(100));
    expect(rewritten.get('data/bytes.bin')).toMatchObject({ method: 8, size: 900, modified: new Date(1980, 0, 1) });
    expect(rewritten.get('data/bytes.bin')?.compressedSize).toBeLessThan(100);

    // Added entries are deflated when there is something to deflate, and dated now.
    expect(text(await rewritten.read('added/new.txt'))).toBe('brand new '.repeat(100));
    expect(rewritten.get('added/new.txt')).toMatchObject({ method: 8, size: 1000 });
    expect(rewritten.get('added/empty.txt')).toMatchObject({ method: 0, size: 0, compressedSize: 0 });
    const added = rewritten.get('added/new.txt')?.modified.getTime() ?? 0;
    expect(added).toBeGreaterThanOrEqual(started - 2000);
    expect(added).toBeLessThanOrEqual(Date.now());
  });

  it('stores a replacement when the original was stored', async () => {
    const archive = await openZip(await fixture('stored.zip'));
    const rewritten = await openZip(await archive.rewrite(new Map([['readme.txt', utf8('aaaa'.repeat(250))]])));
    expect(rewritten.get('readme.txt')).toMatchObject({ method: 0, size: 1000, compressedSize: 1000 });
    expect(text(await rewritten.read('readme.txt'))).toBe('aaaa'.repeat(250));
  });

  it('deflates a replacement and an addition of several megabytes', async () => {
    const { result, sheet } = await rewriteWithLargeParts();
    const rewritten = await openZip(result);
    for (const name of ['readme.txt', 'added/sheet.xml']) {
      expect(rewritten.get(name)).toMatchObject({ method: 8, size: sheet.length });
      expect(rewritten.get(name)?.compressedSize).toBeLessThan(sheet.length / 20);
      expect(sha256(await rewritten.read(name)), name).toBe(sha256(sheet));
    }
    expect(text(await rewritten.read('folder/nested/words.txt'))).toContain('invoice');
  });

  it('keeps the type of the source Blob', async () => {
    const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    const source = new Blob([await bytesOf(await fixture('sample.docx'))], { type });
    const archive = await openZip(source);
    expect((await archive.rewrite(new Map())).type).toBe(type);
  });

  it('carries large entries over as slices of the source, reading only their local headers', async () => {
    const large = 2 * 1024 * 1024;
    const zip = await createZip([
      { name: 'a.bin', data: noise(large, 1) },
      { name: 'b.bin', data: noise(large, 2) },
      { name: 'c.txt', data: utf8('old') },
      { name: 'd.bin', data: noise(large, 3) },
    ]);
    const reads: number[] = [];
    const cuts: number[] = [];
    const archive = await openZip(tracked(zip, reads, cuts));
    reads.length = 0;
    cuts.length = 0;
    const result = await archive.rewrite(new Map([['c.txt', utf8('new')]]));
    expect(reads).toEqual([30, 30, 30]);
    // Three more slices were cut than read: the data of the three entries, part of the result as they are.
    expect(cuts.filter((size) => size === large)).toHaveLength(3);
    expect(cuts).toHaveLength(6);

    const rewritten = await openZip(result);
    expect(text(await rewritten.read('c.txt'))).toBe('new');
    expect(sha256(await rewritten.read('d.bin'))).toBe(sha256(noise(large, 3)));
  });

  it('copies the small entries it keeps out of a few windows, and slices only the large one among them', async () => {
    const large = 2 * 1024 * 1024;
    const content = (index: number): string => `content ${index} `.repeat(5);
    const zip = await createZip([
      ...Array.from({ length: 3000 }, (_, index) => ({
        name: `part-${index}.txt`,
        data: utf8(content(index)),
        compress: index % 2 === 0,
      })),
      { name: 'image.bin', data: noise(large, 5) },
      { name: 'last.txt', data: utf8('last') },
    ]);
    const reads: number[] = [];
    const cuts: number[] = [];
    const archive = await openZip(tracked(zip, reads, cuts));
    reads.length = 0;
    cuts.length = 0;
    const result = await archive.rewrite(
      new Map([
        ['part-500.txt', null],
        ['part-501.txt', utf8('changed')],
      ]),
    );
    // The large entry's header, and a few windows that hold the three thousand small ones.
    expect(reads.length).toBeLessThanOrEqual(4);
    // One slice was cut and not read: the large entry's data.
    expect(cuts.length - reads.length).toBe(1);

    const rewritten = await openZip(result);
    expect(rewritten.entries).toHaveLength(3001);
    for (const index of [0, 1, 499, 502, 1500, 2998, 2999]) {
      expect(text(await rewritten.read(`part-${index}.txt`)), `part ${index}`).toBe(content(index));
      expect(rewritten.get(`part-${index}.txt`)).toEqual(archive.get(`part-${index}.txt`));
    }
    expect(text(await rewritten.read('part-501.txt'))).toBe('changed');
    expect(sha256(await rewritten.read('image.bin'))).toBe(sha256(noise(large, 5)));
    expect(text(await rewritten.read('last.txt'))).toBe('last');
  });

  it('will not carry an encrypted entry over, but can drop or replace it', async () => {
    const archive = await openZip(await fixture('encrypted.zip'));
    await expect(archive.rewrite(new Map([['plain.txt', utf8('changed')]]))).rejects.toMatchObject({
      code: 'encrypted',
    });
    await expect(archive.rewrite(new Map())).rejects.toBeInstanceOf(ZipError);

    const dropped = await openZip(await archive.rewrite(new Map([['secret.txt', null]])));
    expect(dropped.entries.map((entry) => entry.name)).toEqual(['plain.txt']);

    const replaced = await openZip(await archive.rewrite(new Map([['secret.txt', utf8('no longer secret')]])));
    expect(replaced.get('secret.txt')?.encrypted).toBe(false);
    expect(text(await replaced.read('secret.txt'))).toBe('no longer secret');
  });
});

const SOURCES = [
  'stored.zip',
  'deflated.zip',
  'zip64-forced.zip',
  'zip64-directory.zip',
  'streamed.zip',
  'names.zip',
  'comments.zip',
  'bzip2.zip',
  'duplicates.zip',
  'sample.docx',
];

describe.skipIf(!hasOtherTools).each(SOURCES)('rewriting %s, as Python and unzip see the result', (file) => {
  it('yields a sound archive whose untouched entries are byte for byte the originals', async () => {
    const archive = await openZip(await fixture(file));
    const files = archive.entries.filter((entry) => !entry.isDirectory);
    const target = files[files.length - 1].name;
    const replacement = utf8('replacement text\n'.repeat(40));
    const changes = new Map([
      [target, replacement],
      ['added by rewrite/ünïcode.txt', utf8('added\n')],
    ]);
    const path = await saveScratch(`rewritten-${file}.zip`, await archive.rewrite(changes));
    expectToolsAccept(path);

    const before = oracle(fixturePath(file));
    const after = oracle(path);
    expect(after.comment).toBe(before.comment);
    expect(after.entries).toHaveLength(before.entries.length + 1);

    for (const [index, was] of before.entries.entries()) {
      const now = after.entries[index];
      const label = `${file}: ${was.name}`;

      // Every original entry keeps its place, name bytes, name encoding, timestamp, attributes and comment.
      expect(now.local.name, label).toBe(was.local.name);
      expect(now.flags & 0x800, label).toBe(was.flags & 0x800);
      expect(now.modified, label).toEqual(was.modified);
      expect(now.comment, label).toBe(was.comment);
      expect(now.madeBySystem, label).toBe(was.madeBySystem);
      expect(now.externalAttributes, label).toBe(was.externalAttributes);
      expect(now.internalAttributes, label).toBe(was.internalAttributes);

      // Its local header is fresh: real CRC and sizes, no data descriptor, no extra field.
      expect(now.flags & 0x08, label).toBe(0);
      expect(now.extra, label).toBe('');
      expect(now.local, label).toMatchObject({
        signature: 0x04034b50,
        flags: now.flags,
        method: now.method,
        crc32: now.crc32,
        compressedSize: now.compressedSize,
        size: now.size,
        extra: '',
      });

      if (archive.entries[index].name === target) {
        expect(now.sha256, label).toBe(sha256(replacement));
        expect(now.method, label).toBe(was.method === 0 ? 0 : 8);
      } else {
        expect(now.method, label).toBe(was.method);
        expect(now.crc32, label).toBe(was.crc32);
        expect(now.size, label).toBe(was.size);
        expect(now.compressedSize, label).toBe(was.compressedSize);
        expect(now.local.storedSha256, label).toBe(was.local.storedSha256);
        expect(now.sha256, label).toBe(was.sha256);
        expect(now.unreadable, label).toBeNull();
      }
    }

    const added = after.entries[after.entries.length - 1];
    expect(added).toMatchObject({ name: 'added by rewrite/ünïcode.txt', method: 8, flags: 0x800, extra: '' });
    expect(added.sha256).toBe(sha256(utf8('added\n')));
  });
});

describe.skipIf(!hasOtherTools)('what a rewrite keeps and drops', () => {
  it('writes large new parts that Python and unzip extract', async () => {
    const { result, sheet } = await rewriteWithLargeParts();
    const path = await saveScratch('rewritten-large.zip', result);
    expectToolsAccept(path);
    const after = oracle(path);
    expect(after.entries.filter((entry) => entry.sha256 === sha256(sheet)).map((entry) => entry.name)).toEqual([
      'readme.txt',
      'added/sheet.xml',
    ]);
  });

  it('keeps comments and permissions, and drops extra fields', async () => {
    const before = oracle(fixturePath('comments.zip'));
    const archive = await openZip(await fixture('comments.zip'));
    const after = oracle(await saveScratch('rewritten-comments-only.zip', await archive.rewrite(new Map())));

    expect(Buffer.from(after.comment, 'hex').toString()).toBe('archive comment ✓');
    expect(after.entries.map((entry) => Buffer.from(entry.comment, 'hex').toString())).toEqual([
      'runs the thing',
      'ünïcode comment',
      '',
      '',
    ]);
    expect(after.entries.map((entry) => entry.externalAttributes)).toEqual([
      0o100755 * 0x10000,
      0o100640 * 0x10000,
      0x20,
      0o40755 * 0x10000 + 0x10,
    ]);
    expect(before.entries.map((entry) => entry.extra.length / 2)).toEqual([0, 304, 204, 0]);
    expect(after.entries.map((entry) => entry.extra + entry.local.extra)).toEqual(['', '', '', '']);
  });

  it('turns an archive written with data descriptors into one with complete local headers', async () => {
    const before = oracle(fixturePath('streamed.zip'));
    const archive = await openZip(await fixture('streamed.zip'));
    const after = oracle(await saveScratch('rewritten-streamed-only.zip', await archive.rewrite(new Map())));

    expect(before.entries.every((entry) => (entry.local.flags & 0x08) !== 0)).toBe(true);
    expect(before.entries.some((entry) => entry.size > 0 && entry.local.size === 0)).toBe(true);
    expect(after.entries.every((entry) => (entry.local.flags & 0x08) === 0)).toBe(true);
    expect(after.entries.map((entry) => entry.local.size)).toEqual(before.entries.map((entry) => entry.size));
    expect(after.entries.map((entry) => entry.local.crc32)).toEqual(before.entries.map((entry) => entry.crc32));
  });
});
