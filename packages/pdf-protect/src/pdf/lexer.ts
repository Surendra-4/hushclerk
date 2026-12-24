import { latin1 } from './bytes';

const REGULAR = 0;
const WHITESPACE = 1;
const DELIMITER = 2;

/** ISO 32000-1 7.2.2: every byte is white space, a delimiter or a regular character. */
const CHARACTER_CLASS = new Uint8Array(256);
for (const byte of [0x00, 0x09, 0x0a, 0x0c, 0x0d, 0x20]) CHARACTER_CLASS[byte] = WHITESPACE;
for (const char of '()<>[]{}/%') CHARACTER_CLASS[char.charCodeAt(0)] = DELIMITER;

export const isWhitespace = (byte: number): boolean => CHARACTER_CLASS[byte] === WHITESPACE;
export const isRegular = (byte: number): boolean => CHARACTER_CLASS[byte] === REGULAR;

/** `end` is the offset just past the token. A word is a number, a name or a keyword. */
export type Token =
  | { type: 'word'; text: string; end: number }
  | { type: 'string'; bytes: Uint8Array; end: number }
  | { type: '<<' | '>>' | '[' | ']' | 'end'; end: number };

/** \n \r \t \b \f; any other escaped character stands for itself. */
const ESCAPES = new Map([
  [0x6e, 0x0a],
  [0x72, 0x0d],
  [0x74, 0x09],
  [0x62, 0x08],
  [0x66, 0x0c],
]);

const hexValue = (byte: number): number => {
  if (byte >= 0x30 && byte <= 0x39) return byte - 0x30;
  const letter = byte | 0x20;
  return letter >= 0x61 && letter <= 0x66 ? letter - 0x57 : -1;
};

/** Splits `bytes[position, limit)` into tokens. It never fails: damaged syntax yields odd tokens. */
export class Lexer {
  constructor(
    private readonly bytes: Uint8Array,
    private position: number,
    private readonly limit: number,
  ) {}

  next(): Token {
    const { bytes, limit } = this;
    for (;;) {
      this.skipWhitespaceAndComments();
      const start = this.position;
      if (start >= limit) return { type: 'end', end: limit };
      const byte = bytes[start];
      const doubled = start + 1 < limit && bytes[start + 1] === byte;
      if (byte === 0x28) return this.literalString();
      if (byte === 0x3c) return doubled ? this.punctuation('<<', 2) : this.hexString();
      if (byte === 0x3e && doubled) return this.punctuation('>>', 2);
      if (byte === 0x5b) return this.punctuation('[', 1);
      if (byte === 0x5d) return this.punctuation(']', 1);
      if (byte === 0x3e || byte === 0x29) {
        // A closing bracket with nothing to close is noise; a reader would skip it too.
        this.position = start + 1;
        continue;
      }
      let end = start + 1;
      if (byte !== 0x7b && byte !== 0x7d) {
        while (end < limit && CHARACTER_CLASS[bytes[end]] === REGULAR) end++;
      }
      this.position = end;
      return { type: 'word', text: latin1(bytes, start, end), end };
    }
  }

  private punctuation(type: '<<' | '>>' | '[' | ']', length: number): Token {
    this.position += length;
    return { type, end: this.position };
  }

  private skipWhitespaceAndComments(): void {
    const { bytes, limit } = this;
    let position = this.position;
    while (position < limit) {
      const byte = bytes[position];
      if (CHARACTER_CLASS[byte] === WHITESPACE) {
        position++;
      } else if (byte === 0x25) {
        while (position < limit && bytes[position] !== 0x0a && bytes[position] !== 0x0d) position++;
      } else {
        break;
      }
    }
    this.position = position;
  }

  private literalString(): Token {
    const { bytes, limit } = this;
    const start = this.position + 1;
    let end = start;
    let verbatim = true;
    for (let depth = 1; end < limit; end++) {
      const byte = bytes[end];
      if (byte === 0x5c) {
        verbatim = false;
        end++;
      } else if (byte === 0x0d) {
        verbatim = false;
      } else if (byte === 0x28) {
        depth++;
      } else if (byte === 0x29 && --depth === 0) {
        break;
      }
    }
    end = Math.min(end, limit);
    this.position = Math.min(end + 1, limit);
    const value = verbatim ? bytes.subarray(start, end) : this.unescape(start, end);
    return { type: 'string', bytes: value, end: this.position };
  }

  /** ISO 32000-1 7.3.4.2: backslash escapes, and every unescaped end of line reads as one line feed. */
  private unescape(start: number, end: number): Uint8Array {
    const { bytes } = this;
    const value = new Uint8Array(end - start);
    let length = 0;
    for (let i = start; i < end; i++) {
      let byte = bytes[i];
      const lineFeedFollows = i + 1 < end && bytes[i + 1] === 0x0a;
      if (byte === 0x0d) {
        if (lineFeedFollows) i++;
        byte = 0x0a;
      } else if (byte === 0x5c) {
        if (++i >= end) break;
        byte = bytes[i];
        if (byte === 0x0a || byte === 0x0d) {
          // A backslash before an end of line joins the two lines.
          if (byte === 0x0d && i + 1 < end && bytes[i + 1] === 0x0a) i++;
          continue;
        }
        if (byte >= 0x30 && byte <= 0x37) {
          let code = byte - 0x30;
          for (let digits = 1; digits < 3 && i + 1 < end && bytes[i + 1] >= 0x30 && bytes[i + 1] <= 0x37; digits++) {
            code = code * 8 + bytes[++i] - 0x30;
          }
          byte = code & 255;
        } else {
          byte = ESCAPES.get(byte) ?? byte;
        }
      }
      value[length++] = byte;
    }
    return value.subarray(0, length);
  }

  private hexString(): Token {
    const { bytes, limit } = this;
    const start = this.position + 1;
    let end = bytes.indexOf(0x3e, start);
    if (end === -1 || end > limit) end = limit;
    const value = new Uint8Array((end - start + 1) >> 1);
    let length = 0;
    let high = -1;
    for (let i = start; i < end; i++) {
      const digit = hexValue(bytes[i]);
      if (digit === -1) continue;
      if (high === -1) {
        high = digit;
      } else {
        value[length++] = (high << 4) | digit;
        high = -1;
      }
    }
    // An odd number of digits means a final 0 (ISO 32000-1 7.3.4.3).
    if (high !== -1) value[length++] = high << 4;
    this.position = Math.min(end + 1, limit);
    return { type: 'string', bytes: value.subarray(0, length), end: this.position };
  }
}
