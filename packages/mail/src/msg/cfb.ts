import { MsgError } from './error';

/*
 * The Compound File Binary format ([MS-CFB]): the container of .msg files, and of the Office
 * documents before 2007. A file is a header and a run of equal sectors. A FAT chains sectors into
 * streams, a directory names the streams and arranges them in storages (folders), and streams
 * shorter than a cutoff are packed, in sectors of 64 bytes, into one stream that the root owns.
 */

export const CFB_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

const HEADER_SIZE = 512;
const DIRECTORY_ENTRY_SIZE = 128;
const MINI_SECTOR_SIZE = 64;
const DIFAT_ENTRIES_IN_HEADER = 109;

/** Sector numbers above this are markers (free, end of chain, FAT sector, DIFAT sector). */
const MAX_SECTOR = 0xfffffffa;
const NO_ENTRY = 0xffffffff;

const TYPE_STORAGE = 1;
const TYPE_STREAM = 2;
const TYPE_ROOT = 5;

/** Deeper nesting than this is no message: thirty messages attached one inside the other stay well below it. */
const MAX_DEPTH = 100;

const utf16 = new TextDecoder('utf-16le');

/** A storage (it has children) or a stream (it has bytes). */
export interface CfbEntry {
  name: string;
  /** The entries of a storage, by upper-cased name; null for a stream. */
  children: Map<string, CfbEntry> | null;
  /** Size of a stream in bytes. */
  size: number;
  /** First sector of a stream. */
  start: number;
}

export interface CompoundFile {
  root: CfbEntry;
  /** The bytes of a stream. May be a view of the file itself: do not write to it. */
  read(stream: CfbEntry): Uint8Array<ArrayBuffer>;
}

function damaged(what: string): MsgError {
  return new MsgError('damaged', `The file is damaged: ${what}.`);
}

/** The child of a storage by name. Names compare without regard to case, as the format has it. */
export function childOf(storage: CfbEntry, name: string): CfbEntry | null {
  return storage.children?.get(name.toUpperCase()) ?? null;
}

/** Whether the bytes start like a compound file. */
export function isCompoundFile(bytes: Uint8Array): boolean {
  return CFB_SIGNATURE.every((byte, index) => bytes[index] === byte);
}

/**
 * Reads the structure of a compound file. Throws MsgError: `not-msg` for another kind of file,
 * `damaged` for a broken one.
 */
export function openCompoundFile(bytes: Uint8Array<ArrayBuffer>): CompoundFile {
  if (!isCompoundFile(bytes)) throw new MsgError('not-msg', 'The file is not an Outlook message.');
  if (bytes.length < HEADER_SIZE) throw damaged('it ends inside its header');

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const majorVersion = view.getUint16(0x1a, true);
  const sectorSize = 1 << view.getUint16(0x1e, true);
  if ((sectorSize !== 512 && sectorSize !== 4096) || view.getUint16(0x20, true) !== 6) {
    throw damaged('its sector sizes are not ones the format allows');
  }
  const miniCutoff = view.getUint32(0x38, true);

  /** The bytes of a sector. The last one may be cut short: some writers do not pad it. */
  const sector = (number: number): Uint8Array<ArrayBuffer> => {
    const offset = (number + 1) * sectorSize;
    if (offset >= bytes.length) throw damaged('a sector lies beyond its end');
    return bytes.subarray(offset, offset + sectorSize);
  };

  const fat = readFat(view, sector, Math.ceil(bytes.length / sectorSize));

  const readChain = (start: number, size: number): Uint8Array<ArrayBuffer> => {
    const sectors = chain(fat, start, Math.ceil(size / sectorSize));
    const first = sectors[0] ?? 0;
    const offset = (first + 1) * sectorSize;
    // Streams usually lie in one piece; a view of the file then saves copying a large attachment.
    const inOnePiece = sectors.every((number, index) => number === first + index);
    if (inOnePiece && sectors.length * sectorSize >= size && offset + size <= bytes.length) {
      return bytes.subarray(offset, offset + size);
    }
    return sized(gather(sectors.map(sector)), size);
  };

  const entries = readDirectory(gather(chain(fat, view.getUint32(0x30, true)).map(sector)), majorVersion);
  const rootEntry = entries[0];
  if (rootEntry === undefined || rootEntry.type !== TYPE_ROOT) throw damaged('it has no root entry');

  const miniFat = toUint32(gather(chain(fat, view.getUint32(0x3c, true)).map(sector)));
  let miniStream: Uint8Array<ArrayBuffer> | null = null;

  const read = (stream: CfbEntry): Uint8Array<ArrayBuffer> => {
    if (stream.size === 0) return new Uint8Array();
    if (stream.size >= miniCutoff) return readChain(stream.start, stream.size);
    miniStream ??= readChain(rootEntry.start, rootEntry.size);
    const container = miniStream;
    const miniSectors = chain(miniFat, stream.start, Math.ceil(stream.size / MINI_SECTOR_SIZE)).map((number) => {
      const offset = number * MINI_SECTOR_SIZE;
      if (offset >= container.length) throw damaged('a small stream lies beyond the end of its container');
      return container.subarray(offset, offset + MINI_SECTOR_SIZE);
    });
    return sized(gather(miniSectors), stream.size);
  };

  return { root: buildTree(entries), read };
}

/**
 * The sectors of a chain, in order, at most `needed` of them. A chain cannot be longer than its
 * table, so one that is loops, and following it would never end.
 */
function chain(table: Uint32Array, start: number, needed = Infinity): number[] {
  const sectors: number[] = [];
  for (let at = start; at <= MAX_SECTOR && sectors.length < needed; at = table[at]) {
    if (at >= table.length || sectors.length >= table.length) throw damaged('a chain of sectors does not end');
    sectors.push(at);
  }
  return sectors;
}

function gather(parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function sized(bytes: Uint8Array<ArrayBuffer>, size: number): Uint8Array<ArrayBuffer> {
  if (bytes.length < size) throw damaged('a stream is shorter than its size');
  return bytes.subarray(0, size);
}

function toUint32(bytes: Uint8Array<ArrayBuffer>): Uint32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const values = new Uint32Array(bytes.length >>> 2);
  for (let index = 0; index < values.length; index++) values[index] = view.getUint32(index * 4, true);
  return values;
}

/**
 * The file allocation table. The header lists the first 109 of the sectors that hold it; a chain
 * of DIFAT sectors lists the rest, each ending in the number of the next.
 */
function readFat(
  header: DataView,
  sector: (number: number) => Uint8Array<ArrayBuffer>,
  sectorCount: number,
): Uint32Array {
  const fatSectors: number[] = [];
  for (let index = 0; index < DIFAT_ENTRIES_IN_HEADER; index++) {
    fatSectors.push(header.getUint32(0x4c + index * 4, true));
  }
  let next = header.getUint32(0x44, true);
  for (let visited = 0; next <= MAX_SECTOR; visited++) {
    if (visited >= sectorCount) throw damaged('its table of sectors does not end');
    const entries = toUint32(sector(next));
    fatSectors.push(...entries.subarray(0, -1));
    next = entries.at(-1) ?? NO_ENTRY;
  }

  const listed = fatSectors.filter((number) => number <= MAX_SECTOR);
  if (listed.length > sectorCount) throw damaged('its table of sectors is larger than the file');
  return toUint32(gather(listed.map(sector)));
}

interface DirectoryEntry {
  name: string;
  type: number;
  left: number;
  right: number;
  child: number;
  start: number;
  size: number;
}

function readDirectory(directory: Uint8Array<ArrayBuffer>, majorVersion: number): DirectoryEntry[] {
  const view = new DataView(directory.buffer, directory.byteOffset, directory.byteLength);
  const entries: DirectoryEntry[] = [];
  for (let offset = 0; offset + DIRECTORY_ENTRY_SIZE <= directory.length; offset += DIRECTORY_ENTRY_SIZE) {
    // The length counts the terminating null, in bytes of UTF-16.
    const nameLength = Math.min(Math.max(view.getUint16(offset + 0x40, true) - 2, 0), 62);
    // Version 3 files keep sizes in 32 bits and may leave rubbish in the upper half.
    const sizeHigh = majorVersion >= 4 ? view.getUint32(offset + 0x7c, true) : 0;
    entries.push({
      name: utf16.decode(directory.subarray(offset, offset + nameLength)),
      type: directory[offset + 0x42],
      left: view.getUint32(offset + 0x44, true),
      right: view.getUint32(offset + 0x48, true),
      child: view.getUint32(offset + 0x4c, true),
      start: view.getUint32(offset + 0x74, true),
      size: sizeHigh * 2 ** 32 + view.getUint32(offset + 0x78, true),
    });
  }
  return entries;
}

/**
 * Turns the directory into a tree. The children of a storage form a binary search tree linked
 * by left and right siblings. An entry may be reached only once: a second visit means the links
 * loop, and following them would never end.
 */
function buildTree(entries: DirectoryEntry[]): CfbEntry {
  const reached = new Set<number>([0]);

  const build = (entry: DirectoryEntry, depth: number): CfbEntry => {
    const isStorage = entry.type === TYPE_STORAGE || entry.type === TYPE_ROOT;
    const children = isStorage ? new Map<string, CfbEntry>() : null;
    if (children !== null) {
      if (depth > MAX_DEPTH) throw damaged('its storages are nested too deeply');
      const pending = [entry.child];
      for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
        if (id === NO_ENTRY) continue;
        const child = entries[id];
        if (child === undefined || reached.has(id)) throw damaged('its directory loops or points outside itself');
        reached.add(id);
        pending.push(child.left, child.right);
        if (child.type === TYPE_STORAGE || child.type === TYPE_STREAM) {
          children.set(child.name.toUpperCase(), build(child, depth + 1));
        }
      }
    }
    return { name: entry.name, children, size: entry.size, start: entry.start };
  };

  const root = entries[0];
  if (root === undefined) throw damaged('it has no root entry');
  return build(root, 0);
}
