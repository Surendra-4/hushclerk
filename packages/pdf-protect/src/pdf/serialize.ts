import type { ByteBuffer } from './bytes';
import { lookup, nameOf, type PdfDict, type PdfObject } from './objects';

/** Turns the content of a string into what the file stores; absent where nothing is encrypted. */
export type StringCipher = (content: Uint8Array) => Uint8Array;

/**
 * Index in `items` of a signature's /Contents, the one string inside an encrypted file that stays
 * in the clear (ISO 32000-1 7.6.1): it holds the signature over the rest of the file. Recognised
 * the way qpdf does, by /Type and /ByteRange. -1 for any other dictionary.
 */
function signatureContentsIndex(dictionary: PdfDict): number {
  const type = nameOf(lookup(dictionary, 'Type'));
  if ((type !== 'Sig' && type !== 'DocTimeStamp') || lookup(dictionary, 'ByteRange') === undefined) return -1;
  const { items } = dictionary;
  for (let i = items.length - (items.length % 2) - 2; i >= 0; i -= 2) {
    if (nameOf(items[i]) === 'Contents') return items[i + 1].kind === 'string' ? i + 1 : -1;
  }
  return -1;
}

/**
 * Writes an object. Everything but strings is copied as the source spelled it; strings go
 * through `cipher` and are written in hexadecimal, which no ciphertext byte can break out of.
 */
export function writeObject(out: ByteBuffer, object: PdfObject, cipher?: StringCipher): void {
  switch (object.kind) {
    case 'raw':
      out.text(object.text);
      break;
    case 'ref':
      out.text(`${object.number} ${object.generation} R`);
      break;
    case 'string':
      out.text('<');
      out.hex(cipher ? cipher(object.bytes) : object.bytes);
      out.text('>');
      break;
    case 'array':
      out.text('[');
      for (const item of object.items) {
        out.text(' ');
        writeObject(out, item, cipher);
      }
      out.text(' ]');
      break;
    case 'dict': {
      const clear = signatureContentsIndex(object);
      out.text('<<');
      object.items.forEach((item, index) => {
        out.text(' ');
        writeObject(out, item, index === clear ? undefined : cipher);
      });
      out.text(' >>');
    }
  }
}
