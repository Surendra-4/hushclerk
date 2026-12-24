import { ByteBuffer, latin1 } from './pdf/bytes';
import { MAX_OBJECT_NUMBER, type CrossReferences, type XrefEntry } from './pdf/cross-references';
import { ObjectResolver } from './pdf/object-resolver';
import {
  array,
  dict,
  highestReference,
  integer,
  integerOf,
  lookup,
  name,
  nameOf,
  ref,
  replaceEntries,
  string,
  type PdfDict,
  type PdfObject,
} from './pdf/objects';
import { readIndirectObject } from './pdf/parser';
import { writeObject, type StringCipher } from './pdf/serialize';
import { StructureError } from './pdf/structure-error';
import type { PdfVersion, SecurityHandler } from './security/security-handler';

/** Trailer keys that describe the old cross-reference data or are set afresh. */
const REPLACED_TRAILER_KEYS = ['Size', 'Prev', 'XRefStm', 'Encrypt', 'ID', 'Type', 'W', 'Index', 'Length', 'Filter', 'DecodeParms'];

/** The file being written: text and small objects in order, with each stream's place held open. */
class Output {
  readonly body = new ByteBuffer();
  private readonly streams: { at: number; data: Uint8Array; number: number; generation: number }[] = [];
  private streamBytes = 0;

  constructor(private readonly security: SecurityHandler) {}

  /** Offset in the finished file of whatever is written next. */
  get position(): number {
    return this.body.length + this.streamBytes;
  }

  stream(data: Uint8Array, number: number, generation: number): void {
    this.streams.push({ at: this.body.length, data, number, generation });
    this.streamBytes += this.security.encryptedLength(data.length);
  }

  /** Streams are encrypted only now, straight into the result, so no stream is ever held twice. */
  finish(): Uint8Array {
    const file = new Uint8Array(this.position);
    let read = 0;
    let written = 0;
    for (const { at, data, number, generation } of this.streams) {
      file.set(this.body.view(read, at), written);
      written += at - read;
      read = at;
      this.security.encrypt(data, number, generation, file, written);
      written += this.security.encryptedLength(data.length);
    }
    file.set(this.body.view(read), written);
    return file;
  }
}

function parseVersion(text: string | undefined): PdfVersion | undefined {
  const match = /^(\d)\.(\d+)/.exec(text ?? '');
  return match ? { major: Number(match[1]), minor: Number(match[2]) } : undefined;
}

const isLater = (a: PdfVersion, b: PdfVersion): boolean => a.major > b.major || (a.major === b.major && a.minor > b.minor);

const later = (a: PdfVersion, b: PdfVersion | undefined): PdfVersion => (b !== undefined && isLater(b, a) ? b : a);

/**
 * The catalog with the Adobe extension level declared (ISO 32000-1 7.12), as Acrobat and qpdf do
 * for AES-256 in a PDF 1.7 file; undefined when the catalog already declares it.
 */
function withExtensionLevel(catalog: PdfDict, level: number, resolver: ObjectResolver): PdfDict | undefined {
  const declared = resolver.resolve(lookup(catalog, 'Extensions'));
  const extensions = declared?.kind === 'dict' ? declared : dict({});
  const adobe = resolver.resolve(lookup(extensions, 'ADBE'));
  if (adobe?.kind === 'dict' && nameOf(lookup(adobe, 'BaseVersion')) === '1.7') {
    if ((integerOf(lookup(adobe, 'ExtensionLevel')) ?? 0) >= level) return undefined;
  }
  const extension = dict({ BaseVersion: name('1.7'), ExtensionLevel: integer(level) });
  return replaceEntries(catalog, ['Extensions'], { Extensions: replaceEntries(extensions, ['ADBE'], { ADBE: extension }) });
}

/**
 * A stream dictionary for the encrypted data. A /Crypt filter is removed, as qpdf does: it would
 * name a crypt filter of the source's, and "Identity" would even tell readers not to decrypt.
 */
function streamDictionary(dictionary: PdfDict, length: number): PdfDict {
  const filter = lookup(dictionary, 'Filter');
  const parameters = lookup(dictionary, 'DecodeParms');
  const changed: Record<string, PdfObject> = { Length: integer(length) };
  const removed = ['Length'];
  if (nameOf(filter) === 'Crypt') {
    removed.push('Filter', 'DecodeParms');
  } else if (filter?.kind === 'array') {
    const crypt = filter.items.findIndex((item) => nameOf(item) === 'Crypt');
    if (crypt !== -1) {
      removed.push('Filter', 'DecodeParms');
      changed.Filter = array(filter.items.filter((_, index) => index !== crypt));
      if (parameters?.kind === 'array') changed.DecodeParms = array(parameters.items.filter((_, index) => index !== crypt));
      else if (parameters !== undefined) changed.DecodeParms = parameters;
    }
  }
  return replaceEntries(dictionary, removed, changed);
}

const byteWidth = (value: number): number => {
  let width = 1;
  while (value >= 256 ** width) width++;
  return width;
};

/** Runs of consecutive numbers, as [first, count] pairs: the shape of both cross-reference forms. */
function runs(numbers: number[]): [number, number][] {
  const found: [number, number][] = [];
  for (const number of numbers) {
    const last = found[found.length - 1];
    if (last !== undefined && last[0] + last[1] === number) last[1]++;
    else found.push([number, 1]);
  }
  return found;
}

/** The classic table and trailer. `numbers` starts with 0, the head of the (empty) free list. */
function writeXrefTable(out: ByteBuffer, numbers: number[], table: ReadonlyMap<number, XrefEntry>, trailer: PdfDict): void {
  out.text('xref\n');
  for (const [first, count] of runs(numbers)) {
    out.text(`${first} ${count}\n`);
    for (let number = first; number < first + count; number++) {
      const entry = table.get(number);
      if (entry?.kind !== 'offset') out.text('0000000000 65535 f \n');
      else out.text(`${String(entry.offset).padStart(10, '0')} ${String(entry.generation).padStart(5, '0')} n \n`);
    }
  }
  out.text('trailer\n');
  writeObject(out, trailer);
  out.text('\n');
}

/**
 * A cross-reference stream (ISO 32000-1 7.5.8), whose dictionary doubles as the trailer. It is
 * never encrypted, and left uncompressed. A row is a type, then an offset or the number of an
 * object stream, then a generation or an index into that stream.
 */
function writeXrefStream(
  out: ByteBuffer,
  number: number,
  numbers: number[],
  table: ReadonlyMap<number, XrefEntry>,
  trailer: PdfDict,
): void {
  const fields = numbers.map((member): [number, number, number] => {
    const entry = table.get(member);
    if (entry?.kind === 'offset') return [1, entry.offset, entry.generation];
    if (entry?.kind === 'compressed') return [2, entry.stream, entry.index];
    return [0, 0, 65535];
  });
  const widest = (column: number): number => fields.reduce((most, row) => Math.max(most, row[column]), 0);
  const widths = [1, byteWidth(widest(1)), byteWidth(widest(2))];
  const rows = new Uint8Array(fields.length * (widths[0] + widths[1] + widths[2]));
  let end = 0;
  for (const row of fields) {
    row.forEach((value, column) => {
      end += widths[column];
      for (let i = 1, rest = value; i <= widths[column]; i++, rest = Math.floor(rest / 256)) rows[end - i] = rest % 256;
    });
  }
  out.text(`${number} 0 obj\n`);
  writeObject(
    out,
    replaceEntries(trailer, [], {
      Type: name('XRef'),
      W: array(widths.map(integer)),
      Index: array(runs(numbers).flat().map(integer)),
      Length: integer(rows.length),
    }),
  );
  out.text('\nstream\n');
  out.append(rows);
  out.text('\nendstream\nendobj\n');
}

/**
 * Writes the document again with every string and stream encrypted. Objects keep their numbers,
 * their order and their bytes: each is parsed only far enough to find its strings and its stream.
 * Object streams are carried whole, since encrypting the stream covers the objects inside it.
 * What is replaced is the cross-reference data, the trailer and the linearization dictionary,
 * which describe a byte layout that no longer exists.
 *
 * Throws StructureError when the file does not match `references`.
 */
export function writeProtected(
  bytes: Uint8Array,
  references: CrossReferences,
  security: SecurityHandler,
  documentId: Uint8Array,
): Uint8Array {
  const { entries, trailer } = references;
  const resolver = new ObjectResolver(bytes, entries);
  const root = lookup(trailer, 'Root');
  const catalog = root?.kind === 'ref' ? resolver.value(root.number) : undefined;
  if (root?.kind !== 'ref' || catalog?.kind !== 'dict') {
    throw new StructureError('the trailer does not lead to a document catalog');
  }

  const headerVersion = parseVersion(latin1(bytes, 5, 13)) ?? { major: 1, minor: 0 };
  const documentVersion = later(headerVersion, parseVersion(nameOf(resolver.resolve(lookup(catalog, 'Version')))));
  // Beyond PDF 1.7 the scheme is part of the specification and needs no declaring.
  const extendedCatalog =
    security.extensionLevel !== undefined && !isLater(documentVersion, { major: 1, minor: 7 })
      ? withExtensionLevel(catalog, security.extensionLevel, resolver)
      : undefined;

  const out = new Output(security);
  const table = new Map<number, XrefEntry>();
  /** The highest object number referred to by anything written, as far as it is a possible number. */
  let referenced = Math.min(highestReference(trailer), MAX_OBJECT_NUMBER);
  const writeIndirect = (number: number, generation: number, value: PdfObject, data?: Uint8Array, clear = false): void => {
    const cipher: StringCipher = (content) => {
      const sealed = new Uint8Array(security.encryptedLength(content.length));
      security.encrypt(content, number, generation, sealed, 0);
      return sealed;
    };
    referenced = Math.max(referenced, Math.min(highestReference(value), MAX_OBJECT_NUMBER));
    table.set(number, { kind: 'offset', offset: out.position, generation });
    out.body.text(`${number} ${generation} obj\n`);
    if (data === undefined || value.kind !== 'dict') {
      writeObject(out.body, value, clear ? undefined : cipher);
    } else {
      writeObject(out.body, streamDictionary(value, security.encryptedLength(data.length)), cipher);
      out.body.text('\nstream\n');
      out.stream(data, number, generation);
      out.body.text('\nendstream');
    }
    out.body.text('\nendobj\n');
  };

  const version = later(headerVersion, security.version);
  // The second line marks the file as binary for anything that sniffs its type.
  out.body.text(`%PDF-${version.major}.${version.minor}\n%\u00e2\u00e3\u00cf\u00d3\n`);

  const located: { number: number; offset: number; generation: number }[] = [];
  let highest = 0;
  for (const [number, entry] of entries) {
    highest = Math.max(highest, number);
    if (entry.kind === 'offset') located.push({ number, offset: entry.offset, generation: entry.generation });
    else if (entry.kind === 'compressed') table.set(number, entry);
  }
  located.sort((a, b) => a.offset - b.offset);

  /** Numbers of the source's bookkeeping objects, which are not carried over. */
  const discarded: number[] = [];
  let hintStreamOffset: number | undefined;
  located.forEach(({ number, offset, generation }, index) => {
    const limit = index + 1 < located.length ? located[index + 1].offset : bytes.length;
    const object = readIndirectObject(bytes, offset, limit, resolver.lengthOf);
    if (object?.number !== number || object.generation !== generation) {
      throw new StructureError(`object ${number} is not at offset ${offset}`);
    }
    const { value, data } = object;
    const type = value.kind === 'dict' ? nameOf(lookup(value, 'Type')) : undefined;
    if (value.kind === 'dict' && data === undefined && lookup(value, 'Linearized') !== undefined) {
      // /L equal to the file's length means the file really is linearized, so /H can be trusted
      // to point at the hint stream, which is as obsolete as the dictionary itself.
      const hints = lookup(value, 'H');
      if (integerOf(lookup(value, 'L')) === bytes.length && hints?.kind === 'array') {
        hintStreamOffset = integerOf(hints.items[0]);
      }
      discarded.push(number);
    } else if (data !== undefined && (type === 'XRef' || (offset === hintStreamOffset && type === undefined))) {
      discarded.push(number);
    } else {
      writeIndirect(number, generation, number === root.number && extendedCatalog ? extendedCatalog : value, data);
    }
  });
  // A catalog that lives in an object stream cannot be changed in place; a plain copy under the
  // same number takes over, and the copy in the stream is no longer referred to.
  if (extendedCatalog && entries.get(root.number)?.kind === 'compressed') writeIndirect(root.number, 0, extendedCatalog);

  // The objects added here first take the numbers of the discarded ones, which keeps the
  // numbering dense. Any further number has to be one that nothing refers to, or a reference to
  // an object the source never defined would come to point at the new one: so it lies above the
  // cross-reference data, above /Size and above every reference written. (References inside
  // object streams are not seen; there /Size is what guards.)
  const size = integerOf(lookup(trailer, 'Size')) ?? 0;
  let unused = Math.max(highest, referenced, size <= MAX_OBJECT_NUMBER ? size - 1 : 0) + 1;
  const newNumber = (): number => discarded.pop() ?? unused++;

  const replacedKeys = [...REPLACED_TRAILER_KEYS];
  const newEntries: Record<string, PdfObject> = { ID: array([string(documentId), string(documentId)]) };
  const information = lookup(trailer, 'Info');
  if (information?.kind === 'dict') {
    // Nothing in a trailer is encrypted, so a document information dictionary written directly
    // into it would stay readable. As an object of its own it is encrypted like everything else.
    const number = newNumber();
    writeIndirect(number, 0, information);
    replacedKeys.push('Info');
    newEntries.Info = ref(number);
  }
  const encryptNumber = newNumber();
  writeIndirect(encryptNumber, 0, security.dictionary, undefined, true);
  newEntries.Encrypt = ref(encryptNumber);

  // Objects inside object streams can only be listed by a cross-reference stream.
  const xrefNumber = [...table.values()].some((entry) => entry.kind === 'compressed') ? newNumber() : undefined;
  const xrefOffset = out.position;
  if (xrefNumber !== undefined) table.set(xrefNumber, { kind: 'offset', offset: xrefOffset, generation: 0 });
  // A few unused numbers are listed as free, which leaves one run from 0 up: the form of
  // cross-reference data that every reader has met most. Numbers that lie far apart get a run
  // each instead, rather than a table of mostly free entries.
  const used = [...table.keys()].sort((a, b) => a - b);
  const last = used[used.length - 1];
  const numbers = last < 2 * used.length + 16 ? Array.from({ length: last + 1 }, (_, number) => number) : [0, ...used];
  newEntries.Size = integer(last + 1);
  const newTrailer = replaceEntries(trailer, replacedKeys, newEntries);
  if (xrefNumber !== undefined) writeXrefStream(out.body, xrefNumber, numbers, table, newTrailer);
  else writeXrefTable(out.body, numbers, table, newTrailer);
  out.body.text(`startxref\n${xrefOffset}\n%%EOF\n`);
  return out.finish();
}
