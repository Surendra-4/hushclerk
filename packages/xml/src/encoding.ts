import type { DecodeXml, DecodedXml, EncodeXml, XmlEncoding } from './api';
import { XmlSyntaxError } from './error';

/**
 * Offset of the first byte that does not start a well-formed UTF-8 sequence
 * (Unicode Standard, table 3-7).
 */
function firstInvalidUtf8(bytes: Uint8Array, from: number): number {
  let i = from;
  while (i < bytes.length) {
    const lead = bytes[i];
    if (lead < 0x80) {
      i++;
      continue;
    }
    let length = 0;
    let secondMin = 0x80;
    let secondMax = 0xbf;
    if (lead >= 0xc2 && lead <= 0xdf) {
      length = 2;
    } else if (lead >= 0xe0 && lead <= 0xef) {
      length = 3;
      if (lead === 0xe0) secondMin = 0xa0;
      if (lead === 0xed) secondMax = 0x9f;
    } else if (lead >= 0xf0 && lead <= 0xf4) {
      length = 4;
      if (lead === 0xf0) secondMin = 0x90;
      if (lead === 0xf4) secondMax = 0x8f;
    }
    if (length === 0 || i + length > bytes.length) return i;
    if (bytes[i + 1] < secondMin || bytes[i + 1] > secondMax) return i;
    for (let k = 2; k < length; k++) {
      if ((bytes[i + k] & 0xc0) !== 0x80) return i;
    }
    i += length;
  }
  return i;
}

/** Offset of the first byte pair that is an unpaired surrogate, or of a trailing odd byte. */
function firstInvalidUtf16(bytes: Uint8Array, from: number, bigEndian: boolean): number {
  // Where in each pair the more significant byte sits.
  const high = bigEndian ? 0 : 1;
  let i = from;
  while (i + 1 < bytes.length) {
    const top = bytes[i + high] & 0xfc;
    if (top === 0xdc) return i;
    if (top === 0xd8) {
      if (i + 3 >= bytes.length || (bytes[i + 2 + high] & 0xfc) !== 0xdc) return i;
      i += 2;
    }
    i += 2;
  }
  return i;
}

function decodeAs(bytes: Uint8Array, encoding: XmlEncoding, bom: boolean): DecodedXml {
  const from = !bom ? 0 : encoding === 'utf-8' ? 3 : 2;
  // Strict, because a replacement character would not encode back to the bytes it replaced.
  // ignoreBOM keeps a U+FEFF that follows the byte-order mark as the character it is.
  const decoder = new TextDecoder(encoding, { fatal: true, ignoreBOM: true });
  try {
    return { text: decoder.decode(bytes.subarray(from)), encoding, bom };
  } catch (error) {
    const offset =
      encoding === 'utf-8'
        ? firstInvalidUtf8(bytes, from)
        : firstInvalidUtf16(bytes, from, encoding === 'utf-16be');
    // The bytes are fine: the decoder failed for another reason, such as a part too large for one string.
    if (offset === bytes.length) throw error;
    throw new XmlSyntaxError(encoding === 'utf-8' ? 'Invalid UTF-8' : 'Invalid UTF-16', offset);
  }
}

const ENCODING_DECLARATION =
  /^<\?xml(?=[ \t\r\n])[^?>]*?[ \t\r\n]encoding[ \t\r\n]*=[ \t\r\n]*["']([^"']*)["']/;

/**
 * A document that starts with an ASCII "<?xml" is UTF-8 unless its declaration names another
 * ASCII-compatible encoding, and those we do not read. A UTF-16 label here is a known producer
 * mistake (text serialised as UTF-16, then saved as UTF-8); the bytes show it is not UTF-16.
 */
function requireUtf8Declaration(bytes: Uint8Array): void {
  let head = '';
  const limit = Math.min(bytes.length, 200);
  for (let i = 0; i < limit && bytes[i] !== 0x3e; i++) head += String.fromCharCode(bytes[i]);
  const match = ENCODING_DECLARATION.exec(head);
  if (match === null || /^utf-?(8|16(le|be)?)$/i.test(match[1])) return;
  throw new XmlSyntaxError(
    `Unsupported encoding "${match[1]}"`,
    match[0].length - 1 - match[1].length,
  );
}

/**
 * Decodes an XML part to text, without its byte-order mark. The encoding comes from the
 * byte-order mark, or else from how the first two bytes encode "<" (XML 1.0 appendix F); a part
 * with neither is UTF-8. Throws XmlSyntaxError, with a byte offset, when the bytes are not valid
 * in that encoding or the declaration names an encoding other than UTF-8 or UTF-16.
 */
export const decodeXml: DecodeXml = (bytes) => {
  const [b0, b1, b2] = bytes;
  if (b0 === 0xef && b1 === 0xbb && b2 === 0xbf) return decodeAs(bytes, 'utf-8', true);
  if (b0 === 0xff && b1 === 0xfe) return decodeAs(bytes, 'utf-16le', true);
  if (b0 === 0xfe && b1 === 0xff) return decodeAs(bytes, 'utf-16be', true);
  if (b0 === 0x3c && b1 === 0x00) return decodeAs(bytes, 'utf-16le', false);
  if (b0 === 0x00 && b1 === 0x3c) return decodeAs(bytes, 'utf-16be', false);
  requireUtf8Declaration(bytes);
  return decodeAs(bytes, 'utf-8', false);
};

/**
 * Encodes text in the encoding `decodeXml` reported, with a byte-order mark when there was one,
 * so that decoding a part and encoding it again unchanged gives back the same bytes.
 */
export const encodeXml: EncodeXml = (text, like) => {
  if (like.encoding === 'utf-8') {
    const body = new TextEncoder().encode(text);
    if (!like.bom) return body;
    const bytes = new Uint8Array(body.length + 3);
    bytes.set([0xef, 0xbb, 0xbf]);
    bytes.set(body, 3);
    return bytes;
  }
  // Where in each pair the more significant byte sits.
  const high = like.encoding === 'utf-16be' ? 0 : 1;
  const from = like.bom ? 2 : 0;
  const bytes = new Uint8Array(from + text.length * 2);
  if (like.bom) {
    // U+FEFF, in the byte order of everything after it.
    bytes[high] = 0xfe;
    bytes[1 - high] = 0xff;
  }
  for (let i = 0, at = from; i < text.length; i++, at += 2) {
    const unit = text.charCodeAt(i);
    bytes[at + high] = unit >> 8;
    bytes[at + 1 - high] = unit & 0xff;
  }
  return bytes;
};
