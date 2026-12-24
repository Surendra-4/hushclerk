/// <reference path="./pdfjs-core.d.ts" />
import { getDocument, PasswordException, VerbosityLevel } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs';
// The order of the next three imports matters: see hide-post-message.
import './hide-post-message';
import { WorkerMessageHandler } from 'pdfjs-dist/legacy/build/pdf.worker.mjs';
import './restore-post-message';
import { joinTextRuns } from './page-text';
import { PROTECTED_MESSAGE } from './pdf-bytes';
import type { PageRef } from './pdf-bytes';
import { PayslipError } from './payslip-error';

// pdf.js normally parses in a worker of its own, started from a script URL. Given its parser
// here, it runs it in the calling thread instead (PDFWorker in pdf.mjs looks for
// globalThis.pdfjsWorker first): no second worker, and no script to fetch.
Reflect.set(globalThis, 'pdfjsWorker', { WorkerMessageHandler });

interface PageText {
  text: string;
  /** Null for a page the file gives no object number. */
  ref: PageRef | null;
}

/** A PDF opened for reading its text, page by page. */
export interface TextSource {
  readonly pageCount: number;
  page(index: number): Promise<PageText>;
  close(): Promise<void>;
}

/**
 * Opens a PDF with pdf.js. `bytes` is handed over and is empty afterwards.
 * Throws 'password-protected' or 'damaged'.
 */
export async function openTextSource(bytes: Uint8Array): Promise<TextSource> {
  const task = getDocument({
    data: bytes,
    // No URL is given for character maps, standard fonts or decoders, and without one pdf.js has
    // nowhere to fetch them from. This also stops it asking for the standard fonts at all, as it
    // would in Node: reading text needs their metrics, which are built in, not their outlines.
    useSystemFonts: true,
    verbosity: VerbosityLevel.ERRORS,
  });

  let opened: PDFDocumentProxy;
  try {
    opened = await task.promise;
    // A file with an owner password only opens without asking, but is encrypted all the same and
    // cannot be split.
    const { info } = await opened.getMetadata();
    if ('EncryptFilterName' in info && info.EncryptFilterName) {
      throw new PayslipError('password-protected', PROTECTED_MESSAGE);
    }
  } catch (error) {
    await task.destroy();
    if (error instanceof PayslipError) throw error;
    if (error instanceof PasswordException) throw new PayslipError('password-protected', PROTECTED_MESSAGE);
    throw new PayslipError('damaged', 'This PDF is damaged and cannot be read.', { cause: error });
  }

  return {
    pageCount: opened.numPages,
    async page(index) {
      try {
        const page = await opened.getPage(index + 1);
        const { items } = await page.getTextContent();
        page.cleanup();
        return { text: joinTextRuns(items), ref: page.ref };
      } catch (error) {
        throw new PayslipError('damaged', `Page ${index + 1} of this PDF is damaged and cannot be read.`, {
          cause: error,
        });
      }
    },
    close: () => task.destroy(),
  };
}
