import { describe, expect, it } from 'vitest';
import { decodeXml, encodeXml, XmlSyntaxError } from '../src/index';

const TEXT = '<?xml version="1.0"?><a b="é">日本語 😀 &amp; \uFFFD</a>';

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function utf16(text: string, bigEndian: boolean): Uint8Array {
  const bytes = new Uint8Array(text.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < text.length; i++) view.setUint16(i * 2, text.charCodeAt(i), !bigEndian);
  return bytes;
}

function bytes(...parts: (Uint8Array | number[])[]): Uint8Array {
  return Uint8Array.from(parts.flatMap((part) => [...part]));
}

function failure(data: Uint8Array): XmlSyntaxError {
  try {
    decodeXml(data);
  } catch (error) {
    if (error instanceof XmlSyntaxError) return error;
    throw error;
  }
  throw new Error('no error was thrown');
}

describe('decodeXml and encodeXml', () => {
  it.each([
    ['UTF-8', utf8(TEXT), 'utf-8', false],
    ['UTF-8 with a byte-order mark', bytes([0xef, 0xbb, 0xbf], utf8(TEXT)), 'utf-8', true],
    ['UTF-16 little-endian with a byte-order mark', bytes([0xff, 0xfe], utf16(TEXT, false)), 'utf-16le', true],
    ['UTF-16 big-endian with a byte-order mark', bytes([0xfe, 0xff], utf16(TEXT, true)), 'utf-16be', true],
    ['UTF-16 little-endian told by its declaration', utf16(TEXT, false), 'utf-16le', false],
    ['UTF-16 big-endian told by its declaration', utf16(TEXT, true), 'utf-16be', false],
  ] as const)('%s decodes, and encodes back to the same bytes', (_label, data, encoding, bom) => {
    const decoded = decodeXml(data);
    expect(decoded).toEqual({ text: TEXT, encoding, bom });
    expect([...encodeXml(decoded.text, decoded)]).toEqual([...data]);
  });

  it('reads UTF-16 without a byte-order mark even when no declaration follows the "<"', () => {
    expect(decodeXml(utf16('<a>é</a>', false))).toEqual({ text: '<a>é</a>', encoding: 'utf-16le', bom: false });
    expect(decodeXml(utf16('<a>é</a>', true))).toEqual({ text: '<a>é</a>', encoding: 'utf-16be', bom: false });
  });

  it('takes a document with no byte-order mark and no declaration for UTF-8', () => {
    expect(decodeXml(utf8('<a>é</a>'))).toEqual({ text: '<a>é</a>', encoding: 'utf-8', bom: false });
    expect(decodeXml(utf8('  <a/>'))).toEqual({ text: '  <a/>', encoding: 'utf-8', bom: false });
    expect(decodeXml(new Uint8Array())).toEqual({ text: '', encoding: 'utf-8', bom: false });
  });

  it('removes only the byte-order mark itself from the text', () => {
    const decoded = decodeXml(bytes([0xef, 0xbb, 0xbf], utf8('\uFEFF<a/>')));
    expect(decoded).toEqual({ text: '\uFEFF<a/>', encoding: 'utf-8', bom: true });
    expect([...encodeXml(decoded.text, decoded)]).toEqual([0xef, 0xbb, 0xbf, 0xef, 0xbb, 0xbf, ...utf8('<a/>')]);
  });

  it('decodes a view into a larger buffer', () => {
    const padded = bytes([1, 2, 3], [0xff, 0xfe], utf16('<a>é</a>', false), [4, 5]);
    const view = padded.subarray(3, padded.length - 2);
    expect(decodeXml(view).text).toBe('<a>é</a>');
  });

  it('accepts the UTF-8 and UTF-16 labels a declaration may carry', () => {
    for (const label of ['UTF-8', 'utf-8', 'UTF8', 'Utf-8']) {
      const text = `<?xml version="1.0" encoding="${label}"?><a/>`;
      expect(decodeXml(utf8(text))).toEqual({ text, encoding: 'utf-8', bom: false });
    }
    // Text serialised as UTF-16 and then saved as UTF-8 keeps its label; the bytes decide.
    const mislabelled = '<?xml version="1.0" encoding="utf-16"?><a>é</a>';
    expect(decodeXml(utf8(mislabelled))).toEqual({ text: mislabelled, encoding: 'utf-8', bom: false });
  });

  it('refuses an encoding it cannot write back', () => {
    for (const [declaration, offset] of [
      ['<?xml version="1.0" encoding="ISO-8859-1"?>', 30],
      ["<?xml version='1.0' encoding = 'windows-1252' standalone='yes'?>", 32],
      ['<?xml version="1.0"\n\tencoding="US-ASCII"?>', 31],
    ] as const) {
      const error = failure(utf8(`${declaration}<a/>`));
      expect(error.code).toBe('xml-syntax');
      expect(error.offset).toBe(offset);
      expect(error.message).toMatch(/^Unsupported encoding "/);
    }
  });

  it.each([
    ['a byte that starts nothing', bytes(utf8('<a>'), [0xff], utf8('</a>')), 3],
    ['a lead byte without its continuation', bytes(utf8('<a>'), [0xc3, 0x28], utf8('</a>')), 3],
    ['an overlong form', bytes(utf8('<a>é'), [0xc0, 0x80], utf8('</a>')), 5],
    ['an encoded surrogate', bytes(utf8('<a>'), [0xed, 0xa0, 0x80], utf8('</a>')), 3],
    ['a code point past U+10FFFF', bytes(utf8('<a>😀'), [0xf4, 0x90, 0x80, 0x80], utf8('</a>')), 7],
    ['a sequence cut short by the end', bytes(utf8('<a/>'), [0xe6, 0x97]), 4],
    ['a stray continuation byte after a byte-order mark', bytes([0xef, 0xbb, 0xbf], utf8('<a>'), [0x80]), 6],
  ])('reports invalid UTF-8 at the offending byte: %s', (_label, data, offset) => {
    const error = failure(data);
    expect({ message: error.message, offset: error.offset }).toEqual({
      message: `Invalid UTF-8 (at offset ${offset})`,
      offset,
    });
  });

  it.each([
    ['a lone high surrogate', bytes([0xff, 0xfe], utf16('<a>', false), [0x3d, 0xd8], utf16('</a>', false)), 8],
    ['a lone low surrogate', bytes([0xfe, 0xff], utf16('<a>', true), [0xde, 0x00], utf16('</a>', true)), 8],
    ['a high surrogate at the end', bytes(utf16('<a/>', false), [0x3d, 0xd8]), 8],
    ['an odd number of bytes', bytes([0xff, 0xfe], utf16('<a/>', false), [0x20]), 10],
  ])('reports invalid UTF-16 at the offending byte: %s', (_label, data, offset) => {
    const error = failure(data);
    expect({ message: error.message, offset: error.offset }).toEqual({
      message: `Invalid UTF-16 (at offset ${offset})`,
      offset,
    });
  });

  it('encodes characters outside the basic plane in every encoding', () => {
    expect([...encodeXml('😀', { encoding: 'utf-8', bom: false })]).toEqual([0xf0, 0x9f, 0x98, 0x80]);
    expect([...encodeXml('😀', { encoding: 'utf-16le', bom: true })]).toEqual([0xff, 0xfe, 0x3d, 0xd8, 0x00, 0xde]);
    expect([...encodeXml('😀', { encoding: 'utf-16be', bom: true })]).toEqual([0xfe, 0xff, 0xd8, 0x3d, 0xde, 0x00]);
    expect([...encodeXml('', { encoding: 'utf-8', bom: true })]).toEqual([0xef, 0xbb, 0xbf]);
  });
});
