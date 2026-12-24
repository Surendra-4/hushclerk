import { zlibSync } from 'fflate';

const ascii = new TextEncoder();

/** The comment line of bytes above 127 tells transfer programs that the file is binary (PDF 32000-1, 7.5.2). */
const HEADER = Uint8Array.of(...ascii.encode('%PDF-1.7\n'), 0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a);

/** A number as PDF writes it: no exponent, two decimals at most. */
export function num(value: number): string {
  const text = value.toFixed(2).replace(/\.?0+$/, '');
  return text === '-0' ? '0' : text;
}

/** An indirect reference to an object. */
export function ref(id: number): string {
  return `${id} 0 R`;
}

/** A name object; characters outside the plain ones are written as #xx (7.3.5). */
export function pdfName(text: string): string {
  let out = '/';
  for (const byte of ascii.encode(text)) {
    const char = String.fromCharCode(byte);
    out += /[A-Za-z0-9+\-_.]/.test(char) ? char : `#${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

/** UTF-16BE hex digits of `text`, as both text strings and ToUnicode maps spell characters. */
export function utf16Hex(text: string): string {
  let hex = '';
  for (let i = 0; i < text.length; i++) hex += text.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0');
  return hex;
}

/** A text string object: UTF-16BE behind a byte-order mark (7.9.2.2), which carries any character. */
export function textString(text: string): string {
  return `<FEFF${utf16Hex(text)}>`;
}

/**
 * Writes the objects of a PDF file one after another and closes it with the cross-reference
 * table. Objects may be written in any order; one that others must refer to before it exists is
 * reserved first.
 */
export class PdfWriter {
  private readonly chunks: Uint8Array[] = [HEADER];
  /** Byte offset of each object by number; entry 0 is the head of the free list. */
  private readonly offsets: number[] = [0];
  private size = HEADER.length;

  reserve(): number {
    this.offsets.push(0);
    return this.offsets.length - 1;
  }

  /** Writes a dictionary, array or other plain object and returns its number. */
  object(body: string, id: number = this.reserve()): number {
    this.offsets[id] = this.size;
    this.append(ascii.encode(`${id} 0 obj\n${body}\nendobj\n`));
    return id;
  }

  /** Writes `data` as a deflated stream; `entries` are added to its dictionary. */
  stream(data: Uint8Array, entries: string = '', id: number = this.reserve()): number {
    const deflated = zlibSync(data);
    this.offsets[id] = this.size;
    this.append(ascii.encode(`${id} 0 obj\n<< /Length ${deflated.length} /Filter /FlateDecode${entries} >>\nstream\n`));
    this.append(deflated);
    this.append(ascii.encode('\nendstream\nendobj\n'));
    return id;
  }

  /** Ends the file and returns its bytes. `root` is the catalog, `info` the document information. */
  finish(root: number, info: number): Uint8Array<ArrayBuffer> {
    const count = this.offsets.length;
    const tableStart = this.size;
    // Each entry is exactly 20 bytes (7.5.4): offset, generation, type, and a two-byte line end.
    let table = `xref\n0 ${count}\n0000000000 65535 f \n`;
    for (let id = 1; id < count; id++) table += `${String(this.offsets[id]).padStart(10, '0')} 00000 n \n`;
    const trailer = `trailer\n<< /Size ${count} /Root ${ref(root)} /Info ${ref(info)} >>\n`;
    this.append(ascii.encode(`${table}${trailer}startxref\n${tableStart}\n%%EOF\n`));

    const file = new Uint8Array(this.size);
    let at = 0;
    for (const chunk of this.chunks) {
      file.set(chunk, at);
      at += chunk.length;
    }
    return file;
  }

  private append(bytes: Uint8Array): void {
    this.chunks.push(bytes);
    this.size += bytes.length;
  }
}
