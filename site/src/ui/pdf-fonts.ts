import cyrillic from '@fontsource/noto-sans/files/noto-sans-cyrillic-400-normal.woff?url';
import cyrillicBold from '@fontsource/noto-sans/files/noto-sans-cyrillic-700-normal.woff?url';
import cyrillicExt from '@fontsource/noto-sans/files/noto-sans-cyrillic-ext-400-normal.woff?url';
import cyrillicExtBold from '@fontsource/noto-sans/files/noto-sans-cyrillic-ext-700-normal.woff?url';
import devanagari from '@fontsource/noto-sans/files/noto-sans-devanagari-400-normal.woff?url';
import devanagariBold from '@fontsource/noto-sans/files/noto-sans-devanagari-700-normal.woff?url';
import greek from '@fontsource/noto-sans/files/noto-sans-greek-400-normal.woff?url';
import greekBold from '@fontsource/noto-sans/files/noto-sans-greek-700-normal.woff?url';
import greekExt from '@fontsource/noto-sans/files/noto-sans-greek-ext-400-normal.woff?url';
import greekExtBold from '@fontsource/noto-sans/files/noto-sans-greek-ext-700-normal.woff?url';
import latin from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url';
import latinBold from '@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff?url';
import latinExt from '@fontsource/noto-sans/files/noto-sans-latin-ext-400-normal.woff?url';
import latinExtBold from '@fontsource/noto-sans/files/noto-sans-latin-ext-700-normal.woff?url';
import vietnamese from '@fontsource/noto-sans/files/noto-sans-vietnamese-400-normal.woff?url';
import vietnameseBold from '@fontsource/noto-sans/files/noto-sans-vietnamese-700-normal.woff?url';

/**
 * The fonts a PDF export embeds: Noto Sans as plain TrueType files, one file per script, basic
 * Latin first. A PDF writer draws each character with the first font in the list that has it.
 * Between them the files cover Latin, Latin Extended, Cyrillic, Greek, Vietnamese and Devanagari;
 * text in any other script (Chinese, Japanese, Korean, Arabic, Hebrew, Thai, the other Indian
 * scripts) has no glyphs here.
 */
export interface PdfFonts {
  regular: Uint8Array<ArrayBuffer>[];
  /** The bold weight of each font in `regular`, in the same order. */
  bold: Uint8Array<ArrayBuffer>[];
}

/** The font files could not be fetched from the site, or are not what they should be. */
export class PdfFontsError extends Error {
  override readonly name = 'PdfFontsError';
  readonly code = 'fonts-unavailable';
}

const REGULAR = [latin, latinExt, cyrillic, cyrillicExt, greek, greekExt, vietnamese, devanagari];
const BOLD = [latinBold, latinExtBold, cyrillicBold, cyrillicExtBold, greekBold, greekExtBold, vietnameseBold, devanagariBold];

/** "wOFF", the first four bytes of a WOFF 1.0 file. */
const SIGNATURE = 0x774f4646;
const WOFF_HEADER = 44;
const WOFF_ENTRY = 20;
const SFNT_HEADER = 12;
const SFNT_ENTRY = 16;

async function inflated(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  // 'deflate' is the zlib format (RFC 1950), which is how WOFF packs a table.
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * The TrueType font inside a WOFF 1.0 file (W3C WOFF File Format 1.0). The site's fonts are
 * published as WOFF: a font's own tables, each compressed on its own. A PDF writer has to cut a
 * font down to the glyphs a document uses and needs the plain file for that. This unpacks the
 * tables and writes the table directory a plain font file starts with.
 */
async function woffToSfnt(woff: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const view = new DataView(woff.buffer);
  if (woff.length < WOFF_HEADER || view.getUint32(0) !== SIGNATURE) throw new PdfFontsError('Not a WOFF file');
  const flavor = view.getUint32(4);
  const count = view.getUint16(12);
  if (count === 0 || WOFF_HEADER + count * WOFF_ENTRY > woff.length) throw new PdfFontsError('The table directory is cut short');

  const tables = Array.from({ length: count }, (_, index) => {
    const at = WOFF_HEADER + index * WOFF_ENTRY;
    return {
      tag: view.getUint32(at),
      offset: view.getUint32(at + 4),
      storedLength: view.getUint32(at + 8),
      length: view.getUint32(at + 12),
      checksum: view.getUint32(at + 16),
    };
  });
  // Every table starts on a multiple of four bytes.
  const padded = (length: number): number => Math.ceil(length / 4) * 4;
  const directoryEnd = SFNT_HEADER + count * SFNT_ENTRY;

  const sfnt = new Uint8Array(tables.reduce((size, table) => size + padded(table.length), directoryEnd));
  const out = new DataView(sfnt.buffer);
  const entrySelector = Math.floor(Math.log2(count));
  const searchRange = 2 ** entrySelector * SFNT_ENTRY;
  out.setUint32(0, flavor);
  out.setUint16(4, count);
  out.setUint16(6, searchRange);
  out.setUint16(8, entrySelector);
  out.setUint16(10, count * SFNT_ENTRY - searchRange);

  let position = directoryEnd;
  for (const [index, table] of tables.entries()) {
    const at = SFNT_HEADER + index * SFNT_ENTRY;
    out.setUint32(at, table.tag);
    out.setUint32(at + 4, table.checksum);
    out.setUint32(at + 8, position);
    out.setUint32(at + 12, table.length);

    if (table.offset + table.storedLength > woff.length) throw new PdfFontsError('A table is cut short');
    const packed = woff.slice(table.offset, table.offset + table.storedLength);
    // A table that did not shrink is stored as it is.
    const data = table.storedLength < table.length ? await inflated(packed) : packed;
    if (data.length !== table.length) throw new PdfFontsError('A table does not unpack to its stated length');
    sfnt.set(data, position);
    position += padded(table.length);
  }
  return sfnt;
}

async function fetched(asset: string): Promise<Uint8Array<ArrayBuffer>> {
  // The bundler gives an address from the root of the site. `location.origin` completes it on a
  // page and in a worker alike, including a worker started from a blob, where a relative address
  // has nothing to resolve against.
  const response = await fetch(new URL(asset, location.origin));
  if (!response.ok) throw new PdfFontsError(`The font file ${asset} answered ${response.status}`);
  return woffToSfnt(new Uint8Array(await response.arrayBuffer()));
}

let loading: Promise<PdfFonts> | undefined;

async function load(): Promise<PdfFonts> {
  try {
    const [regular, bold] = await Promise.all([Promise.all(REGULAR.map(fetched)), Promise.all(BOLD.map(fetched))]);
    return { regular, bold };
  } catch (cause) {
    if (cause instanceof PdfFontsError) throw cause;
    throw new PdfFontsError('The fonts for PDFs could not be loaded', { cause });
  }
}

/**
 * The fonts for a PDF export, fetched from the site's own files and unpacked. They are fetched
 * once and kept: every later call resolves with the same arrays, which lets a PDF writer keep
 * what it has parsed of them.
 *
 * Call it in the background right after the page has loaded, not when the visitor asks for a
 * PDF: a visitor may go offline to check that nothing is uploaded, and the export has to work
 * then. It runs on a page and in a worker. Rejects with PdfFontsError; a later call tries again.
 */
export function loadPdfFonts(): Promise<PdfFonts> {
  if (loading === undefined) {
    const attempt = load();
    loading = attempt;
    attempt.catch(() => {
      if (loading === attempt) loading = undefined;
    });
  }
  return loading;
}
