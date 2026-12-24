import { childOf } from './cfb';
import type { CfbEntry, CompoundFile } from './cfb';
import { decodeCodePage } from './code-pages';
import { MsgError } from './error';

/*
 * How a .msg file stores MAPI properties ([MS-OXMSG] 2.4). Every object (the message, each
 * recipient, each attachment) is a storage. Its `__properties_version1.0` stream has a header
 * and then 16 bytes per property: the tag (type and id), flags, and the value itself when it has
 * a fixed size. A value of variable size (text, bytes) is a stream of its own, named after the
 * tag: `__substg1.0_0037001F` is property 0x0037 as UTF-16 text.
 */
const PROPERTIES_STREAM = '__properties_version1.0';
const ENTRY_SIZE = 16;

/** Size of the header of the property stream of each kind of object. */
export const HEADER_OF_MESSAGE = 32;
export const HEADER_OF_EMBEDDED_MESSAGE = 24;
export const HEADER_OF_RECIPIENT_OR_ATTACHMENT = 8;

const TYPE_INT32 = 0x0003;
const TYPE_BOOLEAN = 0x000b;
const TYPE_OBJECT = '000D';
const TYPE_STRING8 = '001E';
const TYPE_UNICODE = '001F';
const TYPE_TIME = 0x0040;
const TYPE_BINARY = '0102';

/** 1601-01-01, where FILETIME starts counting, in milliseconds before the Unix epoch. */
const FILETIME_EPOCH_MS = 11_644_473_600_000n;

const utf16 = new TextDecoder('utf-16le');

/** Whether a storage holds a MAPI object: a message, a recipient or an attachment. */
export function hasProperties(storage: CfbEntry): boolean {
  return childOf(storage, PROPERTIES_STREAM) !== null;
}

/** The properties of one object of a message file. */
export class Properties {
  /** Code page of the object's 8-bit strings. Set once the message's own properties have named it. */
  codePage: number;
  private readonly file: CompoundFile;
  private readonly storage: CfbEntry;
  private readonly fixed: DataView;
  /** Offset in `fixed` of the value of each fixed-size property, by tag. */
  private readonly offsets = new Map<number, number>();

  constructor(file: CompoundFile, storage: CfbEntry, headerSize: number, codePage: number) {
    const stream = childOf(storage, PROPERTIES_STREAM);
    if (stream === null) throw new MsgError('damaged', 'The file is damaged: an object has no properties.');
    const bytes = file.read(stream);
    this.file = file;
    this.storage = storage;
    this.codePage = codePage;
    this.fixed = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let offset = headerSize; offset + ENTRY_SIZE <= bytes.length; offset += ENTRY_SIZE) {
      this.offsets.set(this.fixed.getUint32(offset, true), offset + 8);
    }
  }

  /**
   * A text property: stored as UTF-16, or as 8-bit text by programs older than Unicode. 8-bit
   * text is in the object's code page unless the caller knows better.
   */
  text(id: number, codePage = this.codePage): string | null {
    const unicode = this.stream(id, TYPE_UNICODE);
    if (unicode !== null) return withoutTerminator(utf16.decode(this.file.read(unicode)));
    const ansi = this.stream(id, TYPE_STRING8);
    return ansi === null ? null : withoutTerminator(decodeCodePage(this.file.read(ansi), codePage));
  }

  bytes(id: number): Uint8Array<ArrayBuffer> | null {
    const stream = this.stream(id, TYPE_BINARY);
    return stream === null ? null : this.file.read(stream);
  }

  /** The stream that holds a binary property, for its size or to read it later. */
  binaryStream(id: number): CfbEntry | null {
    return this.stream(id, TYPE_BINARY);
  }

  /** The storage of an object property: an attached message, or an embedded OLE object. */
  object(id: number): CfbEntry | null {
    const entry = childOf(this.storage, streamName(id, TYPE_OBJECT));
    return entry === null || entry.children === null ? null : entry;
  }

  int32(id: number): number | null {
    const offset = this.offsets.get(tag(id, TYPE_INT32));
    return offset === undefined ? null : this.fixed.getInt32(offset, true);
  }

  flag(id: number): boolean {
    const offset = this.offsets.get(tag(id, TYPE_BOOLEAN));
    return offset !== undefined && this.fixed.getUint16(offset, true) !== 0;
  }

  /** A time property: a FILETIME, 100-nanosecond steps since 1601, in UTC. */
  time(id: number): Date | null {
    const offset = this.offsets.get(tag(id, TYPE_TIME));
    if (offset === undefined) return null;
    const ticks = this.fixed.getBigUint64(offset, true);
    // Zero and the largest value stand for "never", and a Date cannot hold years past 275760.
    const milliseconds = Number(ticks / 10_000n - FILETIME_EPOCH_MS);
    return ticks === 0n || Math.abs(milliseconds) > 8.64e15 ? null : new Date(milliseconds);
  }

  private stream(id: number, type: string): CfbEntry | null {
    const entry = childOf(this.storage, streamName(id, type));
    return entry === null || entry.children !== null ? null : entry;
  }
}

function tag(id: number, type: number): number {
  return ((id << 16) | type) >>> 0;
}

function streamName(id: number, type: string): string {
  return `__substg1.0_${id.toString(16).toUpperCase().padStart(4, '0')}${type}`;
}

/** Text streams are often written with their terminating null, sometimes with several. */
function withoutTerminator(text: string): string {
  return text.replace(/\0+$/, '');
}
