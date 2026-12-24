import { indexOf, latin1, latin1Bytes } from './bytes';
import { MAX_OBJECT_NUMBER, type CrossReferences, type XrefEntry } from './cross-references';
import { isRegular, isWhitespace, Lexer } from './lexer';
import { openObjectStream } from './object-stream';
import { integerOf, lookup, nameOf, type PdfDict } from './objects';
import { ObjectParser, readIndirectObject, type LengthResolver } from './parser';
import { StructureError } from './structure-error';

const OBJ = latin1Bytes('obj');
const TRAILER = latin1Bytes('trailer');

const isDigit = (byte: number): boolean => byte >= 0x30 && byte <= 0x39;

function ignoringDamage<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch (error) {
    if (error instanceof StructureError) return undefined;
    throw error;
  }
}

/** Offset and object number of everything that reads as an `N G obj` header. */
function findHeaders(bytes: Uint8Array): { offset: number; number: number }[] {
  const headers: { offset: number; number: number }[] = [];
  for (let keyword = indexOf(bytes, OBJ, 0); keyword !== -1; keyword = indexOf(bytes, OBJ, keyword + 1)) {
    if (keyword + OBJ.length < bytes.length && isRegular(bytes[keyword + OBJ.length])) continue;
    let at = keyword;
    const back = (accept: (byte: number) => boolean): number => {
      const from = at;
      while (at > 0 && accept(bytes[at - 1])) at--;
      return from - at;
    };
    if (back(isWhitespace) === 0 || back(isDigit) === 0 || back(isWhitespace) === 0) continue;
    const numberEnd = at;
    if (back(isDigit) === 0 || (at > 0 && isRegular(bytes[at - 1]))) continue;
    headers.push({ offset: at, number: Number(latin1(bytes, at, numberEnd)) });
  }
  return headers;
}

/** The last `trailer` dictionary that names a /Root, with its offset. */
function findTrailer(bytes: Uint8Array): { trailer: PdfDict; offset: number } | undefined {
  let found: { trailer: PdfDict; offset: number } | undefined;
  for (let keyword = indexOf(bytes, TRAILER, 0); keyword !== -1; keyword = indexOf(bytes, TRAILER, keyword + 1)) {
    const after = keyword + TRAILER.length;
    if ((keyword > 0 && isRegular(bytes[keyword - 1])) || (after < bytes.length && isRegular(bytes[after]))) continue;
    const trailer = ignoringDamage(() => new ObjectParser(new Lexer(bytes, after, bytes.length), after).parse());
    if (trailer?.kind === 'dict' && lookup(trailer, 'Root') !== undefined) found = { trailer, offset: keyword };
  }
  return found;
}

/**
 * Rebuilds the cross-reference data by reading the whole file for objects, as readers do when
 * the file's own table is unusable. Where an object number occurs twice the later one counts,
 * which is what appending a revision means. Throws StructureError when no trailer can be found.
 */
export function recoverCrossReferences(bytes: Uint8Array): CrossReferences {
  const headers = findHeaders(bytes);
  const lastHeader = new Map(headers.map((header) => [header.number, header.offset]));
  const lengthOf: LengthResolver = (reference) => {
    const offset = lastHeader.get(reference.number);
    if (offset === undefined) return undefined;
    return integerOf(ignoringDamage(() => readIndirectObject(bytes, offset, bytes.length, () => undefined))?.value);
  };

  const entries = new Map<number, XrefEntry>();
  const definedAt = new Map<number, number>();
  const objectStreams: { number: number; offset: number; dictionary: PdfDict; data: Uint8Array }[] = [];
  let found = findTrailer(bytes);
  let covered = 0;
  for (const { offset } of headers) {
    // Skips what only looks like a header inside the previous object, usually in its stream data.
    if (offset < covered) continue;
    const object = ignoringDamage(() => readIndirectObject(bytes, offset, bytes.length, lengthOf));
    if (object === undefined || object.number === 0 || object.number > MAX_OBJECT_NUMBER) continue;
    covered = object.end;
    entries.set(object.number, { kind: 'offset', offset, generation: object.generation });
    definedAt.set(object.number, offset);
    const { value: dictionary, data } = object;
    if (data === undefined || dictionary.kind !== 'dict') continue;
    const type = nameOf(lookup(dictionary, 'Type'));
    if (type === 'ObjStm') objectStreams.push({ number: object.number, offset, dictionary, data });
    if (type === 'XRef' && lookup(dictionary, 'Root') !== undefined && offset > (found?.offset ?? -1)) {
      found = { trailer: dictionary, offset };
    }
  }

  for (const stream of objectStreams) {
    // A stream whose number was defined again further on is an old revision.
    const current = entries.get(stream.number);
    if (current?.kind !== 'offset' || current.offset !== stream.offset) continue;
    const members = ignoringDamage(() => openObjectStream(stream.dictionary, stream.data));
    members?.numbers.forEach((number, index) => {
      // A stream that lists itself among its members is not to be replaced by that entry.
      if (number === 0 || number === stream.number || number > MAX_OBJECT_NUMBER) return;
      if ((definedAt.get(number) ?? -1) > stream.offset) return;
      entries.set(number, { kind: 'compressed', stream: stream.number, index });
      definedAt.set(number, stream.offset);
    });
  }

  if (found === undefined) throw new StructureError('the file has no trailer that names a document catalog');
  return { entries, trailer: found.trailer };
}
