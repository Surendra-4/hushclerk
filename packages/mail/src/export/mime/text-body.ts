import { base64Lines } from './base64';

export interface EncodedText {
  transferEncoding: '7bit' | 'quoted-printable' | 'base64';
  content: string | Uint8Array<ArrayBuffer>;
}

const utf8 = new TextEncoder();
const HEX = '0123456789ABCDEF';
const TAB = 0x09;
const LF = 0x0a;
const CR = 0x0d;
const SPACE = 0x20;
const EQUALS = 0x3d;
const GREATER_THAN = 0x3e;
const FROM = [0x46, 0x72, 0x6f, 0x6d, 0x20];

/** RFC 2045 6.7 (5): an encoded line is at most 76 characters, the "=" of a soft break included. */
const QP_LINE = 76;

const NOT_PRINTABLE_ASCII = /[^\t\n\r\x20-\x7e]/;

/** RFC 5322 2.1.1 allows 998 characters on a line. */
const OVERLONG_LINE = /[^\r\n]{999}/;

/**
 * Lines that cannot travel as they are even in plain ASCII: mbox writers put a ">" in front of
 * "From " and of ">From ", and "--=_" could be taken for one of the boundaries this package
 * writes. Quoted-printable encodes the first character of such a line and every "=", which
 * rules both out.
 */
const UNSAFE_LINE_START = /^(?:>*From |--=_)/m;

function isSevenBit(canonical: string): boolean {
  return !NOT_PRINTABLE_ASCII.test(canonical) && !OVERLONG_LINE.test(canonical) && !UNSAFE_LINE_START.test(canonical);
}

function hex(byte: number): string {
  return `=${HEX[byte >> 4]}${HEX[byte & 15]}`;
}

function utf8SequenceLength(lead: number): number {
  if (lead >= 0xf0) return 4;
  if (lead >= 0xe0) return 3;
  if (lead >= 0xc0) return 2;
  return 1;
}

/** Quoted-printable (RFC 2045 6.7) of text that uses CRLF for its line breaks. */
function quotedPrintable(bytes: Uint8Array): string {
  const out: string[] = [];
  let line = '';
  /** Whether a line that starts at `at` is one mbox writers rewrite: "From " after any number of ">". */
  const readsFrom = (at: number): boolean => {
    let start = at;
    while (bytes[start] === GREATER_THAN) start++;
    return FROM.every((byte, offset) => bytes[start + offset] === byte);
  };

  let i = 0;
  while (i < bytes.length) {
    const byte = bytes[i];
    if (byte === CR && bytes[i + 1] === LF) {
      out.push(line, '\r\n');
      line = '';
      i += 2;
      continue;
    }
    let unit: string;
    let consumed = 1;
    if (byte === SPACE || byte === TAB) {
      // White space at the end of a line is stripped in transit, so it is written encoded there.
      const endsLine = i + 1 === bytes.length || (bytes[i + 1] === CR && bytes[i + 2] === LF);
      unit = endsLine ? hex(byte) : String.fromCharCode(byte);
    } else if (byte > SPACE && byte < 0x7f && byte !== EQUALS) {
      unit = line === '' && readsFrom(i) ? hex(byte) : String.fromCharCode(byte);
    } else {
      // The bytes of one character stay on one line: some readers decode a line at a time.
      consumed = Math.min(utf8SequenceLength(byte), bytes.length - i);
      unit = '';
      for (let offset = 0; offset < consumed; offset++) unit += hex(bytes[i + offset]);
    }
    if (line.length + unit.length > QP_LINE - 1) {
      out.push(line, '=\r\n');
      line = '';
      // A soft break starts a new line in the file, where "From " needs the same protection.
      if (unit.length === 1 && byte > SPACE && readsFrom(i)) unit = hex(byte);
    }
    line += unit;
    i += consumed;
  }
  out.push(line);
  return out.join('');
}

/**
 * Encodes a text body as UTF-8 with CRLF line breaks, choosing the transfer encoding by content:
 * none for plain short-lined ASCII, quoted-printable when little needs escaping, base64 otherwise.
 * Decoding gives back the text exactly, line breaks apart.
 */
export function encodeText(text: string): EncodedText {
  const canonical = text.replace(/\r\n|\r|\n/g, '\r\n');
  if (isSevenBit(canonical)) return { transferEncoding: '7bit', content: canonical };
  const bytes = utf8.encode(canonical);
  let escapes = 0;
  for (const byte of bytes) {
    if (byte >= 0x7f || byte === EQUALS || (byte < SPACE && byte !== TAB && byte !== CR && byte !== LF)) escapes++;
  }
  // An escaped byte takes three characters where base64 takes four for every three bytes.
  return escapes * 6 <= bytes.length
    ? { transferEncoding: 'quoted-printable', content: quotedPrintable(bytes) }
    : { transferEncoding: 'base64', content: base64Lines(bytes) };
}
