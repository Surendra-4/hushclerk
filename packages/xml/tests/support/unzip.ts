import { inflateRawSync } from 'node:zlib';

const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
const ZIP64_LOCATOR = 0x07064b50;
const ZIP64_EXTRA_FIELD = 0x0001;
/** In a 32-bit field: the real value is in the zip64 record or extra field. */
const IN_ZIP64 = 0xffffffff;

export interface ZipEntry {
  name: string;
  /** Size of the entry once inflated, as the archive declares it. */
  size: number;
  /** Inflates the entry. Throws when its data is damaged. */
  read(): Uint8Array;
}

/**
 * Lists the entries of a zip archive: stored and deflated entries, with or without zip64 records.
 * Office files are plain zips; Outlook for Mac writes its .olm archives as zip64 whatever their size.
 */
export function zipEntries(archive: Uint8Array): ZipEntry[] {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const uint64 = (offset: number): number => Number(view.getBigUint64(offset, true));

  let end = archive.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== END_OF_CENTRAL_DIRECTORY) end--;
  if (end < 0) throw new Error('not a zip archive');
  let count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  if (end >= 20 && view.getUint32(end - 20, true) === ZIP64_LOCATOR) {
    const record = uint64(end - 12);
    count = uint64(record + 32);
    at = uint64(record + 48);
  }

  const entries: ZipEntry[] = [];
  for (; count > 0; count--) {
    const method = view.getUint16(at + 10, true);
    let compressedSize = view.getUint32(at + 20, true);
    let size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraEnd = at + 46 + nameLength + view.getUint16(at + 30, true);
    let local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(archive.subarray(at + 46, at + 46 + nameLength));

    for (let extra = at + 46 + nameLength; extra + 4 <= extraEnd; extra += 4 + view.getUint16(extra + 2, true)) {
      if (view.getUint16(extra, true) !== ZIP64_EXTRA_FIELD) continue;
      // Holds a 64-bit value for each field above that says IN_ZIP64, in this order.
      let field = extra + 4;
      if (size === IN_ZIP64) {
        size = uint64(field);
        field += 8;
      }
      if (compressedSize === IN_ZIP64) {
        compressedSize = uint64(field);
        field += 8;
      }
      if (local === IN_ZIP64) local = uint64(field);
    }

    const dataLength = compressedSize;
    const header = local;
    entries.push({
      name,
      size,
      read() {
        const dataStart = header + 30 + view.getUint16(header + 26, true) + view.getUint16(header + 28, true);
        const data = archive.subarray(dataStart, dataStart + dataLength);
        return method === 0 ? data : inflateRawSync(data);
      },
    });
    at = extraEnd + view.getUint16(at + 32, true);
  }
  return entries;
}

/** Whether a zip entry is one of the XML parts of an Office file, not a picture or other binary part. */
export function isXmlPart(name: string): boolean {
  return /\.(xml|rels|vml)$/i.test(name);
}

/** The XML parts of an Office file by name. */
export function xmlParts(archive: Uint8Array): Map<string, Uint8Array> {
  return new Map(
    zipEntries(archive)
      .filter((entry) => isXmlPart(entry.name))
      .map((entry) => [entry.name, entry.read()]),
  );
}
