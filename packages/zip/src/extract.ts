import { inflateSync } from 'fflate';
import type { ZipEntry } from './api';
import { feed, pieces, streamToBlob, tap } from './blob-stream';
import { readBytes, u16, type Stretch } from './bytes';
import { crc32 } from './crc32';
import type { Directory, Member } from './directory';
import { LOCAL_SIZE, METHOD_DEFLATED, METHOD_STORED } from './format';
import { dataDistance } from './local-header';
import { ZipError } from './zip-error';

/**
 * Every read of a Blob is a round trip to the browser process that costs milliseconds whatever its
 * size, so reading 100,000 small entries one at a time spends minutes on round trips alone. An
 * entry of at most SMALL_ENTRY bytes is therefore not fetched by itself. A window of the source
 * is read from its local header on, and the entries after it are served from that window, also
 * when their reads were started at the same moment.
 *
 * A pass over the archive asks for one window after another, so each is twice the size of the
 * last, up to LARGEST_WINDOW. A read somewhere else starts again at FIRST_WINDOW. A window ends
 * where an entry ends, so it never pulls in part of a large neighbour.
 */
export const SMALL_ENTRY = 64 * 1024;
const FIRST_WINDOW = 256 * 1024;
const LARGEST_WINDOW = 4 * 1024 * 1024;

/**
 * A larger entry is read by itself, header and data in one read as long as its local extra field
 * is no longer than this guess, which it rarely is.
 */
const EXTRA_GUESS = 256;

/**
 * A stored entry above this size has its header read first, so that its data arrives in a buffer
 * of its own and need not be copied out of a shared one.
 */
const COPY_LIMIT = 16 * 1024 * 1024;

/** `blob` inflates entries from this size up as a stream, without holding them whole. */
const STREAM_FROM = 1024 * 1024;

/**
 * How much compressed data the platform's inflater is handed at a time. Everything one piece
 * expands to is produced in one go, so the piece is small: ordinary data comes out a megabyte at
 * a time or less, and even data that deflate packs a thousandfold stays in the tens of megabytes.
 */
const INFLATE_PIECE = 64 * 1024;

/** Deflate cannot expand data by more than this factor. */
const MAX_DEFLATE_RATIO = 1032;

/** A window of the source that is being read. */
interface Fetch {
  readonly start: number;
  readonly end: number;
  readonly done: Promise<Stretch>;
}

function assertReadable(entry: ZipEntry): void {
  if (entry.encrypted) throw new ZipError('encrypted', `${entry.name} is encrypted`);
  if (entry.method !== METHOD_STORED && entry.method !== METHOD_DEFLATED) {
    throw new ZipError('unsupported-method', `${entry.name} uses compression method ${entry.method}`);
  }
}

function damaged(entry: ZipEntry): ZipError {
  return new ZipError('bad-crc', `${entry.name} is damaged`);
}

function cutShort(entry: ZipEntry): ZipError {
  return new ZipError('truncated', `The archive ends inside ${entry.name}`);
}

/** The entry's data as stored, if `stretch` holds all of it, header included. */
function dataIn(stretch: Stretch, { entry, offset }: Member): Uint8Array<ArrayBuffer> | undefined {
  const at = offset - stretch.start;
  if (at < 0 || at + LOCAL_SIZE > stretch.bytes.length) return undefined;
  const start = at + dataDistance(stretch.bytes, at, entry);
  const end = start + entry.compressedSize;
  return end <= stretch.bytes.length ? stretch.bytes.subarray(start, end) : undefined;
}

function inflate(compressed: Uint8Array, entry: ZipEntry): Uint8Array<ArrayBuffer> {
  // A size beyond what deflate can produce comes from a damaged or hostile directory. Refusing it avoids allocating for it.
  if (entry.size > compressed.length * MAX_DEFLATE_RATIO) throw damaged(entry);
  const out = new Uint8Array(entry.size);
  try {
    return inflateSync(compressed, { out });
  } catch {
    throw damaged(entry);
  }
}

async function inflateToBlob(compressed: Blob, entry: ZipEntry, type: string): Promise<Blob> {
  let size = 0;
  let crc = 0;
  const check = tap((chunk) => {
    size += chunk.length;
    if (size > entry.size) throw damaged(entry);
    crc = crc32(chunk, crc);
  });
  const inflater = new DecompressionStream('deflate-raw');
  try {
    const [inflated] = await Promise.all([
      streamToBlob(inflater.readable.pipeThrough(check), type),
      feed(inflater.writable, pieces(compressed, INFLATE_PIECE)),
    ]);
    if (size !== entry.size || crc !== entry.crc32) throw damaged(entry);
    return inflated;
  } catch (error) {
    // Bad deflate data surfaces as a TypeError in browsers and as a zlib error in Node. A source
    // that could not be read surfaces as a DOMException, and that is not the archive's fault.
    if (error instanceof ZipError || error instanceof DOMException) throw error;
    throw damaged(entry);
  }
}

/** Reads the entries of one archive, remembering between reads what it has fetched of the source. */
export class EntryReader {
  private readonly source: Blob;
  private readonly directory: Directory;
  /** The window that arrived last. To begin with, the tail that opening the archive read. */
  private held: Stretch;
  /** Windows on their way, so that reads started together share them. */
  private readonly fetches: Fetch[] = [];
  private windowSize = FIRST_WINDOW;
  /** Where the window asked for last ends. A pass over the archive asks for its next one from there. */
  private lastEnd = Number.NEGATIVE_INFINITY;
  /** Where each entry begins, ascending, and last where the entries end. Built when first needed. */
  private boundaries: Float64Array | undefined;

  constructor(source: Blob, directory: Directory) {
    this.source = source;
    this.directory = directory;
    this.held = directory.tail;
  }

  /** Uncompressed bytes of one entry, checked against the size and CRC in the central directory. */
  async read(member: Member): Promise<Uint8Array<ArrayBuffer>> {
    const { entry } = member;
    assertReadable(entry);
    const stored = await this.stored(member);
    let bytes: Uint8Array<ArrayBuffer>;
    if (entry.method === METHOD_DEFLATED) {
      bytes = inflate(stored, entry);
    } else {
      // Callers get an array that owns its buffer, so `bytes.buffer` is exactly the entry.
      bytes = stored.byteLength === stored.buffer.byteLength ? stored : stored.slice();
    }
    if (bytes.length !== entry.size || crc32(bytes) !== entry.crc32) throw damaged(entry);
    return bytes;
  }

  /**
   * One entry as a Blob. A stored entry is a slice of the source. A large deflated entry is inflated
   * as a stream and checked on the way, so neither its compressed nor its inflated bytes are held whole.
   */
  async blob(member: Member, type = ''): Promise<Blob> {
    const { entry, offset } = member;
    assertReadable(entry);
    if (entry.method === METHOD_DEFLATED && entry.size < STREAM_FROM && entry.compressedSize < STREAM_FROM) {
      return new Blob([await this.read(member)], { type });
    }
    const at = offset - this.held.start;
    const header =
      at >= 0 && at + LOCAL_SIZE <= this.held.bytes.length
        ? this.held.bytes.subarray(at, at + LOCAL_SIZE)
        : await readBytes(this.source, offset, LOCAL_SIZE);
    const start = offset + dataDistance(header, 0, entry);
    const end = start + entry.compressedSize;
    if (end > this.source.size) throw cutShort(entry);
    return entry.method === METHOD_STORED
      ? this.source.slice(start, end, type)
      : inflateToBlob(this.source.slice(start, end), entry, type);
  }

  /**
   * The entry's data as the archive stores it, still compressed and unchecked. It may be a view
   * into a window shared with other entries.
   */
  async stored(member: Member): Promise<Uint8Array<ArrayBuffer>> {
    const inHand = dataIn(this.held, member);
    if (inHand !== undefined) return inHand;
    if (member.entry.compressedSize > SMALL_ENTRY) return this.readAlone(member);
    const { offset } = member;
    const fetch = this.fetches.find(({ start, end }) => start <= offset && offset < end) ?? this.fetchWindow(offset);
    // An archive whose entries overlap or run past the next one's header can leave an entry
    // outside the window that should have held it. It is then read by itself.
    return dataIn(await fetch.done, member) ?? this.readAlone(member);
  }

  private async readAlone(member: Member): Promise<Uint8Array<ArrayBuffer>> {
    const { entry, offset } = member;
    const length = entry.compressedSize;
    const together = entry.method === METHOD_STORED && length > COPY_LIMIT ? 0 : length;
    const nameLength = u16(this.directory.bytes, member.record + 28);
    const head = await readBytes(this.source, offset, LOCAL_SIZE + nameLength + EXTRA_GUESS + together);
    const start = dataDistance(head, 0, entry);
    if (together === length && start + length <= head.length) return head.subarray(start, start + length);
    const data = await readBytes(this.source, offset + start, length);
    if (data.length < length) throw cutShort(entry);
    return data;
  }

  /** Starts reading a window that begins with the entry at `offset`. */
  private fetchWindow(offset: number): Fetch {
    const continuesPass = offset >= this.lastEnd && offset - this.lastEnd <= LARGEST_WINDOW;
    this.windowSize = continuesPass ? Math.min(this.windowSize * 2, LARGEST_WINDOW) : FIRST_WINDOW;
    const end = this.lastBoundary(offset, offset + this.windowSize);
    this.lastEnd = end;
    const done = readBytes(this.source, offset, end - offset).then((bytes) => (this.held = { start: offset, bytes }));
    const fetch: Fetch = { start: offset, end, done };
    this.fetches.push(fetch);
    const forget = (): void => {
      this.fetches.splice(this.fetches.indexOf(fetch), 1);
    };
    done.then(forget, forget);
    return fetch;
  }

  /** The last place at or before `limit` where an entry ends, or `limit` if none lies after `start`. */
  private lastBoundary(start: number, limit: number): number {
    this.boundaries ??= Float64Array.from([
      ...this.directory.members.map((member) => member.offset),
      this.directory.offset,
    ]).sort();
    const boundaries = this.boundaries;
    let low = 0;
    let high = boundaries.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (boundaries[middle] <= limit) low = middle + 1;
      else high = middle;
    }
    const boundary = low > 0 ? boundaries[low - 1] : limit;
    return boundary > start ? boundary : limit;
  }
}
