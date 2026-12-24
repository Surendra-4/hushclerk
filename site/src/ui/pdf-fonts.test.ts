import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { messageToPdf } from '@odt/mail/export';
import type { MailMessage, Mailbox } from '@odt/mail/model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PdfFonts } from './pdf-fonts';

const require = createRequire(import.meta.url);
const ORIGIN = 'https://hushclerk.test';

/** Every address the code under test fetched, in order. */
let fetched: string[];
/** Decides what the site answers for a font file; the file itself unless a test says otherwise. */
let answer: (fileName: string, bytes: Uint8Array<ArrayBuffer>) => Response;

/** A fresh copy of the module, whose fonts have not been fetched yet. */
async function freshLoad(): Promise<() => Promise<PdfFonts>> {
  vi.resetModules();
  return (await import('./pdf-fonts')).loadPdfFonts;
}

beforeEach(() => {
  fetched = [];
  answer = (_fileName, bytes) => new Response(bytes);
  vi.stubGlobal('location', { origin: ORIGIN });
  // Stands in for the site: serves the published font files from the package on disk.
  vi.stubGlobal('fetch', async (address: URL) => {
    fetched.push(address.href);
    const fileName = /noto-sans-[a-z-]+-[47]00-normal\.woff/.exec(address.pathname)?.[0];
    if (fileName === undefined) return new Response(null, { status: 404 });
    return answer(fileName, new Uint8Array(readFileSync(require.resolve(`@fontsource/noto-sans/files/${fileName}`))));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** The sum of a stretch of a font as big-endian 32-bit words, which is how a font's checksums are made. */
function checksum(view: DataView, start: number, length: number): number {
  let sum = 0;
  for (let at = start; at < start + length; at += 4) sum = (sum + view.getUint32(at)) >>> 0;
  return sum;
}

/** The names of a font's tables, after checking each table against the checksum recorded for it. */
function checkedTables(font: Uint8Array<ArrayBuffer>): string[] {
  const view = new DataView(font.buffer);
  // TrueType outlines.
  expect(view.getUint32(0)).toBe(0x00010000);
  const tags: string[] = [];
  for (let index = 0; index < view.getUint16(4); index++) {
    const at = 12 + index * 16;
    const tag = String.fromCharCode(...new Uint8Array(font.buffer, at, 4));
    const offset = view.getUint32(at + 8);
    const length = Math.ceil(view.getUint32(at + 12) / 4) * 4;
    expect(offset % 4, tag).toBe(0);
    // The head table's own checksum is taken with its adjustment field as zero.
    const adjustment = tag === 'head' ? view.getUint32(offset + 8) : 0;
    expect((checksum(view, offset, length) - adjustment) >>> 0, tag).toBe(view.getUint32(at + 4));
    tags.push(tag);
  }
  return tags;
}

const MESSAGE: MailMessage = {
  id: '1',
  folderId: 'inbox',
  subject: 'Zażółć gęślą jaźń: Ελληνικά, Кириллица, Tiếng Việt, हिन्दी',
  from: { name: 'Ada', address: 'ada@example.com' },
  to: [],
  date: new Date(Date.UTC(2024, 2, 21)),
  attachmentCount: 0,
  cc: [],
  bcc: [],
  replyTo: [],
  messageId: null,
  inReplyTo: null,
  references: [],
  text: 'नमस्ते\n',
  html: null,
  attachments: [],
};

const MAILBOX: Mailbox = {
  format: 'eml',
  folders: [{ id: 'inbox', name: 'Inbox', parentId: null, messageCount: 1 }],
  messageCount: 1,
  list: async () => [],
  message: async () => MESSAGE,
  attachment: async () => new Blob(),
  source: async () => null,
};

describe('loadPdfFonts', () => {
  it("fetches the site's own font files and gives each back as a plain font whose tables check out", async () => {
    const loadPdfFonts = await freshLoad();
    const { regular, bold } = await loadPdfFonts();

    expect(fetched).toHaveLength(16);
    expect(fetched.every((address) => address.startsWith(`${ORIGIN}/`))).toBe(true);
    expect(fetched.filter((address) => address.includes('-400-normal.woff'))).toHaveLength(8);
    // Basic Latin first: a PDF writer draws a character with the first font that has it.
    expect(fetched[0]).toContain('noto-sans-latin-400-normal.woff');
    expect(regular).toHaveLength(8);
    expect(bold).toHaveLength(8);
    for (const font of [...regular, ...bold]) {
      const tables = checkedTables(font);
      expect(tables).toEqual([...tables].sort());
      expect(tables).toEqual(expect.arrayContaining(['cmap', 'glyf', 'head', 'hmtx', 'loca', 'maxp']));
    }
  });

  it('gives fonts a PDF writer can cut down and embed', async () => {
    const loadPdfFonts = await freshLoad();
    const { regular, bold } = await loadPdfFonts();
    const pdf = await messageToPdf(MAILBOX, MESSAGE.id, { fonts: regular, boldFont: bold });
    expect(new TextDecoder().decode(await pdf.slice(0, 5).arrayBuffer())).toBe('%PDF-');
    expect(pdf.size).toBeGreaterThan(2000);
  });

  it('fetches once and gives the same arrays to every caller', async () => {
    const loadPdfFonts = await freshLoad();
    const [first, second] = await Promise.all([loadPdfFonts(), loadPdfFonts()]);
    const third = await loadPdfFonts();
    expect(fetched).toHaveLength(16);
    expect(second).toBe(first);
    expect(third.regular[0]).toBe(first.regular[0]);
  });

  it.each([
    ['is missing', (): Response => new Response(null, { status: 404 })],
    ['is cut short', (_name: string, bytes: Uint8Array<ArrayBuffer>): Response => new Response(bytes.slice(0, 1000))],
    ['is not a WOFF file', (): Response => new Response(new Uint8Array(64))],
    [
      'cannot be reached',
      (): Response => {
        throw new TypeError('Failed to fetch');
      },
    ],
  ])('rejects when a font file %s, and tries again the next time', async (_what, broken) => {
    const loadPdfFonts = await freshLoad();
    answer = (fileName, bytes) => (fileName.includes('devanagari-700') ? broken(fileName, bytes) : new Response(bytes));
    await expect(loadPdfFonts()).rejects.toMatchObject({ name: 'PdfFontsError', code: 'fonts-unavailable' });

    answer = (_fileName, bytes) => new Response(bytes);
    expect((await loadPdfFonts()).bold).toHaveLength(8);
  });
});
