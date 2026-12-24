import { describe, expect, it } from 'vitest';
import { openZip } from '../src/index';
import { bytesOf, fixture, localDate, manifest, sha256 } from './support';

const PYTHON_ARCHIVES = [
  'stored.zip',
  'deflated.zip',
  'zip64-forced.zip',
  'zip64-directory.zip',
  'streamed.zip',
  'names.zip',
  'comments.zip',
  'duplicates.zip',
];

describe.each(PYTHON_ARCHIVES)('reading %s, written by Python zipfile', (file) => {
  const expected = manifest[file].entries;

  it('lists the entries as the central directory describes them', async () => {
    const archive = await openZip(await fixture(file));
    expect(archive.entries).toEqual(
      expected.map(({ sha256: _content, modified, ...entry }) => ({ ...entry, modified: localDate(modified) })),
    );
  });

  it('reads every entry, as bytes and as a Blob', async () => {
    const archive = await openZip(await fixture(file));
    for (const [index, entry] of archive.entries.entries()) {
      const bytes = await archive.read(entry);
      expect(sha256(bytes), entry.name).toBe(expected[index].sha256);
      expect(bytes.byteLength, entry.name).toBe(bytes.buffer.byteLength);
      expect(sha256(await bytesOf(await archive.blob(entry))), entry.name).toBe(expected[index].sha256);
    }
  });
});

describe('archives that bend the rules', () => {
  it('opens an archive with stray bytes after its end record', async () => {
    const padded = new Blob([await fixture('deflated.zip'), new Uint8Array(300)]);
    const archive = await openZip(padded);
    expect(archive.entries).toHaveLength(manifest['deflated.zip'].entries.length);
    expect(sha256(await archive.read('readme.txt'))).toBe(manifest['deflated.zip'].entries[0].sha256);
  });

  it('reads a zeroed timestamp as the first day the format can hold', async () => {
    const bytes = await bytesOf(await fixture('stored.zip'));
    const firstRecord = bytes.findIndex(
      (_, at) => bytes[at] === 0x50 && bytes[at + 1] === 0x4b && bytes[at + 2] === 1 && bytes[at + 3] === 2,
    );
    // The time and date words of the first central directory record.
    bytes.fill(0, firstRecord + 12, firstRecord + 16);
    const archive = await openZip(new Blob([bytes]));
    expect(archive.entries[0].modified).toEqual(new Date(1980, 0, 1));
  });
});

describe('names', () => {
  it('finds entries by name, and nothing for a name the archive lacks', async () => {
    const archive = await openZip(await fixture('names.zip'));
    expect(archive.get('日本語/ファイル.txt')).toBe(archive.entries[1]);
    expect(archive.get('café-Ü.txt')).toBe(archive.entries[4]);
    expect(archive.get('missing.txt')).toBeUndefined();
    expect(new TextDecoder().decode(await archive.read('unflagged-żółw.txt'))).toBe('named unflagged-żółw.txt\n');
  });

  it('resolves a repeated name to the last entry, and an entry object to itself', async () => {
    const archive = await openZip(await fixture('duplicates.zip'));
    const [first, , last] = archive.entries;
    expect(archive.get('same.txt')).toBe(last);
    expect(new TextDecoder().decode(await archive.read('same.txt'))).toBe('second\n');
    expect(new TextDecoder().decode(await archive.read(first))).toBe('first\n');
    expect(new TextDecoder().decode(await archive.read(last))).toBe('second\n');
    expect(new TextDecoder().decode(await archive.read(structuredClone(first)))).toBe('second\n');
  });
});
