import { lastIndexOf, latin1Bytes } from './bytes';
import { decodeStructureStream } from './decode-stream';
import { Lexer, type Token } from './lexer';
import { integerOf, lookup, nameOf, type PdfDict } from './objects';
import { ObjectParser, readIndirectObject } from './parser';
import { StructureError } from './structure-error';

/** Where the file says an object is: nowhere, at a byte offset, or inside an object stream. */
export type XrefEntry =
  | { kind: 'free' }
  | { kind: 'offset'; offset: number; generation: number }
  | { kind: 'compressed'; stream: number; index: number };

export interface CrossReferences {
  /** By object number. Free entries are kept: they say that an older revision's object is gone. */
  entries: Map<number, XrefEntry>;
  /** The newest trailer dictionary; for a file with cross-reference streams, that stream's dictionary. */
  trailer: PdfDict;
}

/**
 * The highest object number a file may use (ISO 32000-1 annex C). Entries beyond it are ignored,
 * as Acrobat ignores them; that also keeps a hostile number from reaching arithmetic.
 */
export const MAX_OBJECT_NUMBER = 0x7fffff;

const STARTXREF = latin1Bytes('startxref');
const FREE: XrefEntry = { kind: 'free' };

const unsigned = (token: Token): number | undefined =>
  token.type === 'word' && /^\d+$/.test(token.text) ? Number(token.text) : undefined;

/** Sections are read newest first, so the first entry seen for a number is the one in force. */
function record(entries: Map<number, XrefEntry>, number: number, entry: XrefEntry): void {
  if (number === 0 || number > MAX_OBJECT_NUMBER || entries.has(number)) return;
  // Offset 0 holds the file header, never an object; writers that mean "free" sometimes say this.
  entries.set(number, entry.kind === 'offset' && entry.offset === 0 ? FREE : entry);
}

function readTable(parser: ObjectParser, entries: Map<number, XrefEntry>): PdfDict {
  for (;;) {
    const token = parser.take();
    if (token.type === 'word' && token.text === 'trailer') break;
    const first = unsigned(token);
    const count = unsigned(parser.take());
    if (first === undefined || count === undefined) throw new StructureError('a cross-reference table is malformed');
    for (let i = 0; i < count; i++) {
      const offset = unsigned(parser.take());
      const generation = unsigned(parser.take());
      const type = parser.take();
      const inUse = type.type === 'word' && type.text === 'n';
      if (offset === undefined || generation === undefined || !(inUse || (type.type === 'word' && type.text === 'f'))) {
        throw new StructureError('a cross-reference table is malformed');
      }
      record(entries, first + i, inUse ? { kind: 'offset', offset, generation } : FREE);
    }
  }
  const trailer = parser.parse();
  if (trailer?.kind !== 'dict') throw new StructureError('a cross-reference table has no trailer dictionary');
  return trailer;
}

function readStream(bytes: Uint8Array, offset: number, entries: Map<number, XrefEntry>): PdfDict {
  const object = readIndirectObject(bytes, offset, bytes.length, () => undefined);
  if (object?.data === undefined || object.value.kind !== 'dict' || nameOf(lookup(object.value, 'Type')) !== 'XRef') {
    throw new StructureError(`there is no cross-reference section at offset ${offset}`);
  }
  const dictionary = object.value;
  const widths = lookup(dictionary, 'W');
  const index = lookup(dictionary, 'Index');
  const [typeWidth, secondWidth, thirdWidth] = widths?.kind === 'array' ? widths.items.map(integerOf) : [];
  const ranges = index?.kind === 'array' ? index.items.map(integerOf) : [0, integerOf(lookup(dictionary, 'Size'))];
  if (typeWidth === undefined || secondWidth === undefined || thirdWidth === undefined) {
    throw new StructureError('a cross-reference stream has no usable /W');
  }
  const rowLength = typeWidth + secondWidth + thirdWidth;
  if (rowLength === 0) throw new StructureError('a cross-reference stream has no usable /W');

  const rows = decodeStructureStream(dictionary, object.data);
  const field = (start: number, width: number): number => {
    let value = 0;
    for (let i = start; i < start + width; i++) value = value * 256 + rows[i];
    return value;
  };
  let row = 0;
  for (let range = 0; range + 1 < ranges.length; range += 2) {
    const first = ranges[range];
    const count = ranges[range + 1];
    if (first === undefined || count === undefined || row + count * rowLength > rows.length) {
      throw new StructureError('a cross-reference stream does not match its /Index');
    }
    for (let i = 0; i < count; i++, row += rowLength) {
      const type = typeWidth === 0 ? 1 : field(row, typeWidth);
      const second = field(row + typeWidth, secondWidth);
      const third = field(row + typeWidth + secondWidth, thirdWidth);
      if (type === 1) record(entries, first + i, { kind: 'offset', offset: second, generation: third });
      else if (type === 2) record(entries, first + i, { kind: 'compressed', stream: second, index: third });
      else record(entries, first + i, FREE);
    }
  }
  return dictionary;
}

/** Reads one cross-reference section, in either form, and returns its trailer dictionary. */
function readSection(bytes: Uint8Array, offset: number, entries: Map<number, XrefEntry>): PdfDict {
  const parser = new ObjectParser(new Lexer(bytes, offset, bytes.length), offset);
  const first = parser.peek();
  if (first.type === 'word' && first.text === 'xref') {
    parser.take();
    return readTable(parser, entries);
  }
  return readStream(bytes, offset, entries);
}

/**
 * Follows `startxref` and the /Prev chain through every revision of the file.
 * Throws StructureError when the chain cannot be followed.
 */
export function readCrossReferences(bytes: Uint8Array): CrossReferences {
  const keyword = lastIndexOf(bytes, STARTXREF);
  if (keyword === -1) throw new StructureError('the file has no startxref');
  const entries = new Map<number, XrefEntry>();
  const visited = new Set<number>();
  let trailer: PdfDict | undefined;
  let offset = unsigned(new Lexer(bytes, keyword + STARTXREF.length, bytes.length).next());
  while (offset !== undefined && !visited.has(offset)) {
    visited.add(offset);
    const section = readSection(bytes, offset, entries);
    trailer ??= section;
    // A hybrid file keeps the objects that old readers must not see in a stream beside the table
    // (ISO 32000-1 7.5.8.4). It ranks after the table and before the previous revision.
    const hybrid = integerOf(lookup(section, 'XRefStm'));
    if (hybrid !== undefined && !visited.has(hybrid)) {
      visited.add(hybrid);
      readStream(bytes, hybrid, entries);
    }
    offset = integerOf(lookup(section, 'Prev'));
  }
  if (trailer === undefined) throw new StructureError('startxref is not followed by an offset');
  return { entries, trailer };
}
