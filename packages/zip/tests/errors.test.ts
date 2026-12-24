import { describe, expect, it } from 'vitest';
import { createZip, openZip, ZipError, type ZipErrorCode } from '../src/index';
import { bytesOf, fixture, manifest, noise, sha256, utf8 } from './support';

async function expectZipError(action: Promise<unknown>, code: ZipErrorCode): Promise<void> {
  const error: unknown = await action.then(
    () => undefined,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(ZipError);
  expect(error).toMatchObject({ name: 'ZipError', code });
}

/** A copy of a fixture with some bytes changed. */
async function patched(name: string, patch: (bytes: Uint8Array) => void): Promise<Blob> {
  const bytes = await bytesOf(await fixture(name));
  patch(bytes);
  return new Blob([bytes]);
}

/** Position of the last central directory record, the one for the archive's last entry. */
function lastRecord(bytes: Uint8Array): number {
  for (let at = bytes.length - 4; at >= 0; at--) {
    if (bytes[at] === 0x50 && bytes[at + 1] === 0x4b && bytes[at + 2] === 1 && bytes[at + 3] === 2) return at;
  }
  throw new Error('no central directory record');
}

describe('files that are not archives', () => {
  it.each([
    ['an empty file', new Blob([])],
    ['a short text file', new Blob(['hello'])],
    ['a large file of other data', new Blob([noise(200_000, 5)])],
  ])('rejects %s as not-zip', async (_label, blob) => {
    await expectZipError(openZip(blob), 'not-zip');
  });
});

describe('incomplete archives', () => {
  it('reports an archive whose end is missing as truncated', async () => {
    const whole = await fixture('stored.zip');
    await expectZipError(openZip(whole.slice(0, whole.size - 500)), 'truncated');
    await expectZipError(openZip(whole.slice(0, 2000)), 'truncated');
  });

  it('reports an archive with a piece missing from the middle as truncated', async () => {
    const whole = await fixture('stored.zip');
    await expectZipError(openZip(new Blob([whole.slice(0, 1000), whole.slice(1200)])), 'truncated');
  });

  it('refuses an archive with other bytes ahead of it, which readers disagree on', async () => {
    const whole = await fixture('stored.zip');
    // Two archives end to end: by the offsets as written the first is read, shifted by its length the second.
    await expectZipError(openZip(new Blob([whole, whole])), 'bad-crc');
    await expectZipError(openZip(new Blob([noise(300, 7), whole])), 'bad-crc');
    await expectZipError(openZip(new Blob([whole.slice(0, 1000), noise(40, 3), whole.slice(1000)])), 'bad-crc');
  });

  it('reports a missing ZIP64 end record as truncated', async () => {
    const damaged = await patched('zip64-directory.zip', (bytes) => {
      // The locator, 20 bytes before the end record, points at the ZIP64 end record: send it past the end.
      bytes.set([0xff, 0xff, 0xff, 0x7f], bytes.length - 22 - 20 + 8);
    });
    await expectZipError(openZip(damaged), 'truncated');
  });

  it.each([
    ['a little', 60_000],
    ['a lot', 16_000_000],
  ])('reports an entry whose data would run %s past the end as truncated', async (_label, claimed) => {
    const damaged = await patched('stored.zip', (bytes) => {
      // The directory claims more stored bytes for the last entry than the file has left.
      new DataView(bytes.buffer).setUint32(lastRecord(bytes) + 20, claimed, true);
    });
    const archive = await openZip(damaged);
    const last = archive.entries[archive.entries.length - 1];
    await expectZipError(archive.read(last), 'truncated');
    await expectZipError(archive.blob(last), 'truncated');
    await expectZipError(archive.rewrite(new Map()), 'truncated');
  });
});

describe('damaged entries', () => {
  it('rejects stored data that does not match its CRC', async () => {
    const archive = await openZip(await patched('stored.zip', (bytes) => (bytes[100] ^= 0xff)));
    await expectZipError(archive.read('readme.txt'), 'bad-crc');
    expect(await archive.read('data/bytes.bin')).toHaveLength(2048);
  });

  it('rejects deflated data that is corrupt', async () => {
    for (const at of [45, 60, 120, 190]) {
      const archive = await openZip(await patched('deflated.zip', (bytes) => (bytes[at] ^= 0x55)));
      await expectZipError(archive.read('readme.txt'), 'bad-crc');
    }
  });

  it('rejects an entry whose local header is not where the directory points', async () => {
    const archive = await openZip(await patched('deflated.zip', (bytes) => bytes.fill(0, 0, 4)));
    await expectZipError(archive.read('readme.txt'), 'bad-crc');
    await expectZipError(archive.rewrite(new Map()), 'bad-crc');
  });

  it('rejects a directory that claims more content than the data could hold', async () => {
    const damaged = await patched('deflated.zip', (bytes) => {
      // Claim an uncompressed size of 3 GB for the last entry.
      bytes[lastRecord(bytes) + 27] = 0xc0;
    });
    const archive = await openZip(damaged);
    await expectZipError(archive.read(archive.entries[archive.entries.length - 1]), 'bad-crc');
  });

  describe('in a large deflated entry streamed to a Blob', () => {
    const text = utf8('a line of text that compresses\n'.repeat(100_000));

    /** An archive of one large deflated entry, with `damage` applied given where its directory record is. */
    async function damagedArchive(damage: (view: DataView, record: number) => void): Promise<Blob> {
      const bytes = await bytesOf(await createZip([{ name: 'big.txt', data: text, compress: true }]));
      damage(new DataView(bytes.buffer), lastRecord(bytes));
      return new Blob([bytes]);
    }

    it('accepts the entry when nothing is wrong', async () => {
      const archive = await openZip(await damagedArchive(() => undefined));
      expect(archive.get('big.txt')?.compressedSize).toBeGreaterThan(4000);
      expect((await archive.blob('big.txt')).size).toBe(text.length);
    });

    it.each<[string, (view: DataView, record: number) => void]>([
      ['a flipped byte', (view) => view.setUint8(2000, view.getUint8(2000) ^ 0xff)],
      ['data that stops early', (view, record) => view.setUint32(record + 20, 3000, true)],
      ['more content than the directory says', (view, record) => view.setUint32(record + 24, 2_000_000, true)],
      ['less content than the directory says', (view, record) => view.setUint32(record + 24, 3_200_000, true)],
    ])('rejects %s', async (_label, damage) => {
      const archive = await openZip(await damagedArchive(damage));
      await expectZipError(archive.blob('big.txt'), 'bad-crc');
    });
  });
});

describe('entries that cannot be read', () => {
  it('reports an encrypted entry as encrypted, and still reads the others', async () => {
    const archive = await openZip(await fixture('encrypted.zip'));
    expect(archive.get('secret.txt')?.encrypted).toBe(true);
    await expectZipError(archive.read('secret.txt'), 'encrypted');
    await expectZipError(archive.blob('secret.txt'), 'encrypted');
    expect(new TextDecoder().decode(await archive.read('plain.txt'))).toBe('not secret\n');
  });

  it('reports a compression method it does not implement', async () => {
    const archive = await openZip(await fixture('bzip2.zip'));
    expect(archive.get('packed.txt')?.method).toBe(12);
    await expectZipError(archive.read('packed.txt'), 'unsupported-method');
    await expectZipError(archive.blob('packed.txt'), 'unsupported-method');
    expect(sha256(await archive.read('normal.txt'))).toBe(manifest['bzip2.zip'].entries[1].sha256);
  });

  it('reports a name the archive does not have', async () => {
    const archive = await openZip(await fixture('stored.zip'));
    await expectZipError(archive.read('nope.txt'), 'missing-entry');
    await expectZipError(archive.blob('nope.txt'), 'missing-entry');
  });
});
