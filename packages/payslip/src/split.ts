import {
  EncryptedPDFError,
  ParseSpeeds,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFInvalidObject,
  PDFName,
  PDFPageLeaf,
  PDFPageTree,
  PDFRef,
  PDFStream,
} from 'pdf-lib';
import type { PDFObject, PDFPage } from 'pdf-lib';
import { PROTECTED_MESSAGE } from './pdf-bytes';
import type { PageRef } from './pdf-bytes';
import { PayslipError } from './payslip-error';
import { pruneResources } from './resources';
import type { Pruned } from './resources';

const ANNOTS = PDFName.of('Annots');
const PARENT = PDFName.of('Parent');
/** What a page gets from the page tree above it when it does not say itself (PDF 32000-1, table 30). */
const INHERITED = ['Resources', 'MediaBox', 'CropBox', 'Rotate'].map(PDFName.of);
/**
 * What a page is: its size, its content and what the content draws with. Everything else a page
 * dictionary can hold (annotations, article threads, structure and application data) may point
 * at other pages, and copying a page copies whatever it points at.
 */
const PAGE_ITSELF = new Set(
  [
    'Type',
    'Parent',
    'MediaBox',
    'CropBox',
    'BleedBox',
    'TrimBox',
    'ArtBox',
    'Rotate',
    'UserUnit',
    'Resources',
    'Contents',
    'Group',
  ].map(PDFName.of),
);

const ENCRYPT = Array.from('/Encrypt', (char) => char.charCodeAt(0));

/** Whether the file has an /Encrypt entry, which sits unencrypted in its trailer. */
function namesEncryption(bytes: Uint8Array): boolean {
  for (let at = bytes.indexOf(ENCRYPT[0]); at !== -1; at = bytes.indexOf(ENCRYPT[0], at + 1)) {
    // The key ends there: "/EncryptMetadata" is a different one.
    const after = String.fromCharCode(bytes[at + ENCRYPT.length] ?? 0x20);
    if (ENCRYPT.every((byte, offset) => bytes[at + offset] === byte) && !/[A-Za-z]/.test(after)) return true;
  }
  return false;
}

/** A PDF opened for cutting pages out of it. */
export interface SplitSource {
  /** Every page of the file, in order. */
  readonly pageRefs: readonly PageRef[];
  /** A new PDF of the given pages, in the given order, holding nothing that belongs to any other page. */
  extract(pages: readonly number[]): Promise<Uint8Array>;
  /** Whether a page extracted so far had links, comments or form fields, which are not copied. */
  annotationsDropped(): boolean;
}

/**
 * Opens a PDF with pdf-lib and makes sure every page can be cut out on its own.
 * Throws 'password-protected', 'damaged' or 'unsupported'.
 */
export async function openSplitSource(bytes: Uint8Array): Promise<SplitSource> {
  let source: PDFDocument;
  let pages: PDFPage[];
  let annotated: boolean[];
  try {
    // Pausing between objects only matters on a page's main thread.
    source = await PDFDocument.load(bytes, { updateMetadata: false, parseSpeed: ParseSpeeds.Fastest });
    pages = source.getPages();
    const pruned: Pruned = new Set();
    annotated = pages.map(({ node }) => isolate(node, pruned));
  } catch (error) {
    // pdf-lib reports encryption only once it has parsed the whole file, and an encrypted file
    // with object streams fails before that, on a stream it cannot inflate.
    if (error instanceof EncryptedPDFError || namesEncryption(bytes)) {
      throw new PayslipError('password-protected', PROTECTED_MESSAGE);
    }
    throw new PayslipError('damaged', 'This PDF is damaged and cannot be split.', { cause: error });
  }
  checkCopies(pages);

  let annotationsDropped = false;
  return {
    pageRefs: pages.map(({ ref }) => ({ num: ref.objectNumber, gen: ref.generationNumber })),
    annotationsDropped: () => annotationsDropped,
    async extract(indexes) {
      const output = await PDFDocument.create();
      for (const page of await output.copyPages(source, [...indexes])) output.addPage(page);
      annotationsDropped ||= indexes.some((index) => annotated[index]);
      // Classic cross-reference tables rather than object streams: a few hundred bytes more, read
      // by every viewer however old. Pauses between objects are for a page's main thread.
      return output.save({ useObjectStreams: false, objectsPerTick: Infinity });
    },
  };
}

/**
 * Reduces a page to what it is by itself, with everything it inherits written into it.
 * Returns whether it had annotations.
 */
function isolate(node: PDFPageLeaf, pruned: Pruned): boolean {
  const annotations = node.lookup(ANNOTS);
  pruneResources(node, pruned);
  for (const key of INHERITED) {
    const inherited = node.has(key) ? undefined : node.getInheritableAttribute(key);
    if (inherited !== undefined) node.set(key, inherited);
  }
  for (const key of node.keys()) {
    if (!PAGE_ITSELF.has(key)) node.delete(key);
  }
  return annotations instanceof PDFArray && annotations.size() > 0;
}

/**
 * Follows every reference a copy of the pages would follow, and refuses the file when that
 * reaches something that must not end up in a payslip.
 */
function checkCopies(pages: readonly PDFPage[]): void {
  const seen = new Set<PDFObject>();
  for (const { node } of pages) {
    const { context } = node;
    const pending: (PDFObject | undefined)[] = node.entries().flatMap(([key, value]) => (key === PARENT ? [] : [value]));
    while (pending.length > 0) {
      const object = pending.pop();
      if (object === undefined || seen.has(object)) continue;
      if (object instanceof PDFInvalidObject) {
        // pdf-lib keeps an object it could not parse as raw bytes. Copied into another file, the
        // references inside those bytes would point at whatever has their numbers there.
        throw new PayslipError('damaged', 'Part of this PDF is damaged and cannot be copied.');
      }
      if (object instanceof PDFPageLeaf || object instanceof PDFPageTree) {
        // The other page would come along, out of sight but inside the file.
        throw new PayslipError(
          'unsupported',
          'The pages of this PDF refer to one another in a way that cannot be split safely.',
        );
      }
      let inside: readonly (PDFObject | undefined)[];
      if (object instanceof PDFRef) inside = [context.lookup(object)];
      else if (object instanceof PDFDict) inside = object.values();
      else if (object instanceof PDFArray) inside = object.asArray();
      else if (object instanceof PDFStream) inside = object.dict.values();
      else continue;
      seen.add(object);
      for (const part of inside) pending.push(part);
    }
  }
}
