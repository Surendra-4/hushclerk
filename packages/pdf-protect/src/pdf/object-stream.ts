import { decodeStructureStream } from './decode-stream';
import { Lexer } from './lexer';
import { integerOf, lookup, NULL, type PdfDict, type PdfObject } from './objects';
import { ObjectParser } from './parser';
import { StructureError } from './structure-error';

/** A decoded object stream (ISO 32000-1 7.5.7): many objects compressed together. */
export interface ObjectStream {
  /** Object number of each member, in the order of the stream's index. */
  numbers: number[];
  /** Where each member starts in `data`. */
  offsets: number[];
  data: Uint8Array;
}

export function openObjectStream(dictionary: PdfDict, encoded: Uint8Array): ObjectStream {
  const data = decodeStructureStream(dictionary, encoded);
  const count = integerOf(lookup(dictionary, 'N'));
  const first = integerOf(lookup(dictionary, 'First'));
  if (count === undefined || first === undefined) throw new StructureError('an object stream lacks /N or /First');
  const index = new Lexer(data, 0, Math.min(first, data.length));
  const numbers: number[] = [];
  const offsets: number[] = [];
  for (let i = 0; i < count; i++) {
    const number = index.next();
    const offset = index.next();
    if (number.type !== 'word' || offset.type !== 'word' || !/^\d+$/.test(number.text) || !/^\d+$/.test(offset.text)) {
      throw new StructureError('an object stream has a malformed index');
    }
    numbers.push(Number(number.text));
    offsets.push(first + Number(offset.text));
  }
  return { numbers, offsets, data };
}

export function readMember(stream: ObjectStream, index: number): PdfObject {
  const start = stream.offsets[index];
  return new ObjectParser(new Lexer(stream.data, start, stream.data.length), start).parse() ?? NULL;
}
