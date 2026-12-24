import type { XrefEntry } from './cross-references';
import { openObjectStream, readMember, type ObjectStream } from './object-stream';
import { integerOf, type PdfObject } from './objects';
import { readIndirectObject, type LengthResolver } from './parser';

/** Finds single objects through the cross-reference data, whether stored plainly or in an object stream. */
export class ObjectResolver {
  private readonly objectStreams = new Map<number, ObjectStream | undefined>();

  constructor(
    private readonly bytes: Uint8Array,
    private readonly entries: ReadonlyMap<number, XrefEntry>,
  ) {}

  /** The value of object `number`; undefined when the file does not define it. */
  value(number: number): PdfObject | undefined {
    const entry = this.entries.get(number);
    if (entry?.kind === 'offset') {
      const object = readIndirectObject(this.bytes, entry.offset, this.bytes.length, () => undefined);
      return object?.number === number ? object.value : undefined;
    }
    if (entry?.kind === 'compressed') {
      const stream = this.objectStream(entry.stream);
      if (stream === undefined) return undefined;
      // Where the entry's index and the stream's own list of numbers disagree, the list is
      // believed, as qpdf, MuPDF and PDFium do.
      const index = stream.numbers[entry.index] === number ? entry.index : stream.numbers.indexOf(number);
      return index === -1 ? undefined : readMember(stream, index);
    }
    return undefined;
  }

  /** The object itself, or what it points to when it is a reference. */
  resolve(object: PdfObject | undefined): PdfObject | undefined {
    return object?.kind === 'ref' ? this.value(object.number) : object;
  }

  readonly lengthOf: LengthResolver = (reference) => integerOf(this.value(reference.number));

  private objectStream(number: number): ObjectStream | undefined {
    if (this.objectStreams.has(number)) return this.objectStreams.get(number);
    // Marked before reading, so a stream whose /Length points into itself does not recurse forever.
    this.objectStreams.set(number, undefined);
    const entry = this.entries.get(number);
    if (entry?.kind !== 'offset') return undefined;
    const object = readIndirectObject(this.bytes, entry.offset, this.bytes.length, this.lengthOf);
    if (object?.number !== number || object.data === undefined || object.value.kind !== 'dict') return undefined;
    const stream = openObjectStream(object.value, object.data);
    this.objectStreams.set(number, stream);
    return stream;
  }
}
