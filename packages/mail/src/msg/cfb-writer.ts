import { CFB_SIGNATURE } from './cfb';

/*
 * Writes a compound file ([MS-CFB], version 3: sectors of 512 bytes). Layout, in sector order:
 * directory, mini FAT, the stream that holds the small streams, the large streams, FAT, DIFAT.
 */

const SECTOR_SIZE = 512;
const MINI_SECTOR_SIZE = 64;
const MINI_CUTOFF = 4096;
const DIRECTORY_ENTRY_SIZE = 128;
const FAT_ENTRIES_PER_SECTOR = SECTOR_SIZE / 4;
const DIFAT_ENTRIES_IN_HEADER = 109;

const FREE = 0xffffffff;
const END_OF_CHAIN = 0xfffffffe;
const FAT_SECTOR = 0xfffffffd;
const DIFAT_SECTOR = 0xfffffffc;
const NO_ENTRY = 0xffffffff;

const TYPE_STORAGE = 1;
const TYPE_STREAM = 2;
const TYPE_ROOT = 5;
const RED = 0;
const BLACK = 1;

/** A stream (it has data) or a storage (it has children) to write. */
export interface CfbNode {
  name: string;
  data?: Uint8Array;
  children?: CfbNode[];
}

interface Entry {
  name: string;
  type: number;
  color: number;
  left: number;
  right: number;
  child: number;
  data: Uint8Array | null;
  start: number;
  size: number;
}

/** A compound file with `children` in its root storage. `classId` (16 bytes) says what kind of document it is. */
export function writeCompoundFile(children: readonly CfbNode[], classId: Uint8Array): Uint8Array<ArrayBuffer> {
  const entries: Entry[] = [entry('Root Entry', TYPE_ROOT, null)];
  entries[0].child = addChildren(entries, children);

  const small = entries.filter((item) => item.data !== null && item.size > 0 && item.size < MINI_CUTOFF);
  const large = entries.filter((item) => item.data !== null && item.size >= MINI_CUTOFF);

  // Small streams, each in whole mini sectors, one after the other in the root's stream.
  const miniFat: number[] = [];
  for (const stream of small) {
    stream.start = miniFat.length;
    const count = Math.ceil(stream.size / MINI_SECTOR_SIZE);
    for (let index = 1; index < count; index++) miniFat.push(stream.start + index);
    miniFat.push(END_OF_CHAIN);
  }
  const miniStreamSize = miniFat.length * MINI_SECTOR_SIZE;

  const sectorsFor = (bytes: number): number => Math.ceil(bytes / SECTOR_SIZE);
  const directorySectors = sectorsFor(entries.length * DIRECTORY_ENTRY_SIZE);
  const miniFatSectors = sectorsFor(miniFat.length * 4);
  const miniStreamSectors = sectorsFor(miniStreamSize);

  let next = 0;
  const take = (count: number): number => {
    const first = next;
    next += count;
    return first;
  };
  const directoryStart = take(directorySectors);
  const miniFatStart = take(miniFatSectors);
  const miniStreamStart = take(miniStreamSectors);
  for (const stream of large) stream.start = take(sectorsFor(stream.size));
  const contentSectors = next;

  // The FAT has an entry for every sector, the FAT's and the DIFAT's own included.
  let fatSectors = 0;
  let difatSectors = 0;
  for (;;) {
    const needed = Math.ceil((contentSectors + fatSectors + difatSectors) / FAT_ENTRIES_PER_SECTOR);
    const neededDifat = Math.ceil(Math.max(0, needed - DIFAT_ENTRIES_IN_HEADER) / (FAT_ENTRIES_PER_SECTOR - 1));
    if (needed === fatSectors && neededDifat === difatSectors) break;
    fatSectors = needed;
    difatSectors = neededDifat;
  }
  const fatStart = take(fatSectors);
  const difatStart = take(difatSectors);

  const fat = new Uint32Array(fatSectors * FAT_ENTRIES_PER_SECTOR).fill(FREE);
  const chain = (start: number, count: number): void => {
    for (let index = 1; index < count; index++) fat[start + index - 1] = start + index;
    if (count > 0) fat[start + count - 1] = END_OF_CHAIN;
  };
  chain(directoryStart, directorySectors);
  chain(miniFatStart, miniFatSectors);
  chain(miniStreamStart, miniStreamSectors);
  for (const stream of large) chain(stream.start, sectorsFor(stream.size));
  fat.fill(FAT_SECTOR, fatStart, fatStart + fatSectors);
  fat.fill(DIFAT_SECTOR, difatStart, difatStart + difatSectors);

  entries[0].start = miniStreamSectors === 0 ? END_OF_CHAIN : miniStreamStart;
  entries[0].size = miniStreamSize;

  const file = new Uint8Array((1 + next) * SECTOR_SIZE);
  const view = new DataView(file.buffer);
  const offsetOf = (sector: number): number => (1 + sector) * SECTOR_SIZE;

  file.set(CFB_SIGNATURE, 0);
  view.setUint16(0x18, 0x003e, true); // minor version
  view.setUint16(0x1a, 3, true); // major version
  view.setUint16(0x1c, 0xfffe, true); // little-endian
  view.setUint16(0x1e, 9, true); // sectors of 2^9 bytes
  view.setUint16(0x20, 6, true); // mini sectors of 2^6 bytes
  view.setUint32(0x2c, fatSectors, true);
  view.setUint32(0x30, directoryStart, true);
  view.setUint32(0x38, MINI_CUTOFF, true);
  view.setUint32(0x3c, miniFatSectors === 0 ? END_OF_CHAIN : miniFatStart, true);
  view.setUint32(0x40, miniFatSectors, true);
  view.setUint32(0x44, difatSectors === 0 ? END_OF_CHAIN : difatStart, true);
  view.setUint32(0x48, difatSectors, true);

  // The header lists the first 109 FAT sectors; DIFAT sectors list the rest, each ending in the next one's number.
  for (let index = 0; index < DIFAT_ENTRIES_IN_HEADER; index++) {
    view.setUint32(0x4c + index * 4, index < fatSectors ? fatStart + index : FREE, true);
  }
  for (let sector = 0; sector < difatSectors; sector++) {
    const offset = offsetOf(difatStart + sector);
    for (let slot = 0; slot < FAT_ENTRIES_PER_SECTOR - 1; slot++) {
      const index = DIFAT_ENTRIES_IN_HEADER + sector * (FAT_ENTRIES_PER_SECTOR - 1) + slot;
      view.setUint32(offset + slot * 4, index < fatSectors ? fatStart + index : FREE, true);
    }
    const following = sector === difatSectors - 1 ? END_OF_CHAIN : difatStart + sector + 1;
    view.setUint32(offset + SECTOR_SIZE - 4, following, true);
  }

  fat.forEach((value, index) => view.setUint32(offsetOf(fatStart) + index * 4, value, true));
  miniFat.forEach((value, index) => view.setUint32(offsetOf(miniFatStart) + index * 4, value, true));
  // What is left of the last mini FAT sector is unused.
  for (let index = miniFat.length; index < miniFatSectors * FAT_ENTRIES_PER_SECTOR; index++) {
    view.setUint32(offsetOf(miniFatStart) + index * 4, FREE, true);
  }

  for (const stream of small) {
    if (stream.data !== null) file.set(stream.data, offsetOf(miniStreamStart) + stream.start * MINI_SECTOR_SIZE);
  }
  for (const stream of large) {
    if (stream.data !== null) file.set(stream.data, offsetOf(stream.start));
  }

  const directory = offsetOf(directoryStart);
  for (let index = 0; index < directorySectors * (SECTOR_SIZE / DIRECTORY_ENTRY_SIZE); index++) {
    writeEntry(view, directory + index * DIRECTORY_ENTRY_SIZE, entries[index], index === 0 ? classId : null);
  }
  return file;
}

function entry(name: string, type: number, data: Uint8Array | null): Entry {
  return {
    name: name.slice(0, 31),
    type,
    color: BLACK,
    left: NO_ENTRY,
    right: NO_ENTRY,
    child: NO_ENTRY,
    data,
    start: data === null || data.length > 0 ? 0 : END_OF_CHAIN,
    size: data?.length ?? 0,
  };
}

/** Adds a storage's children to the directory and returns the entry at the top of their tree. */
function addChildren(entries: Entry[], children: readonly CfbNode[]): number {
  const sorted = [...children].sort(compareNames);
  const ids = sorted.map((node) => {
    const item =
      node.children === undefined
        ? entry(node.name, TYPE_STREAM, node.data ?? new Uint8Array())
        : entry(node.name, TYPE_STORAGE, null);
    return entries.push(item) - 1;
  });
  sorted.forEach((node, index) => {
    if (node.children !== undefined) entries[ids[index]].child = addChildren(entries, node.children);
  });

  // Siblings form a red-black tree. Taking the middle of each sorted run gives a tree whose levels
  // are all full but the last; with that last level red and the rest black it is a valid one.
  const depthOfLastLevel = Math.floor(Math.log2(ids.length || 1));
  const isComplete = ids.length === 2 ** (depthOfLastLevel + 1) - 1;
  const link = (from: number, to: number, depth: number): number => {
    if (from >= to) return NO_ENTRY;
    const middle = (from + to) >>> 1;
    const node = entries[ids[middle]];
    node.color = depth === depthOfLastLevel && !isComplete && depth > 0 ? RED : BLACK;
    node.left = link(from, middle, depth + 1);
    node.right = link(middle + 1, to, depth + 1);
    return ids[middle];
  };
  return link(0, ids.length, 0);
}

/** [MS-CFB] 2.6.4: a shorter name sorts first; names of one length compare by their upper-cased UTF-16. */
function compareNames(left: CfbNode, right: CfbNode): number {
  if (left.name.length !== right.name.length) return left.name.length - right.name.length;
  const a = left.name.toUpperCase();
  const b = right.name.toUpperCase();
  return a < b ? -1 : a > b ? 1 : 0;
}

function writeEntry(view: DataView, offset: number, item: Entry | undefined, classId: Uint8Array | null): void {
  if (item === undefined) {
    // An unused slot at the end of the last directory sector.
    for (const field of [0x44, 0x48, 0x4c]) view.setUint32(offset + field, NO_ENTRY, true);
    return;
  }
  for (let index = 0; index < item.name.length; index++) {
    view.setUint16(offset + index * 2, item.name.charCodeAt(index), true);
  }
  view.setUint16(offset + 0x40, (item.name.length + 1) * 2, true);
  view.setUint8(offset + 0x42, item.type);
  view.setUint8(offset + 0x43, item.color);
  view.setUint32(offset + 0x44, item.left, true);
  view.setUint32(offset + 0x48, item.right, true);
  view.setUint32(offset + 0x4c, item.child, true);
  if (classId !== null) new Uint8Array(view.buffer, view.byteOffset + offset + 0x50, 16).set(classId.subarray(0, 16));
  view.setUint32(offset + 0x74, item.start, true);
  view.setUint32(offset + 0x78, item.size, true);
}
