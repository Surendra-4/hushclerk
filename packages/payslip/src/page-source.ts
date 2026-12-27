import { PDFDocument } from 'pdf-lib';
import type { BuildRequest } from './api';
import { PayslipError } from './payslip-error';
import { checkIsPdf, digestOf } from './pdf-bytes';
import { openSplitSource } from './split';
import type { SplitSource } from './split';

/** The PDFs of a job, for cutting pages out of whichever they are in. */
export interface PageSource {
  /** A new PDF of the given pages of the job, in the given order. */
  extract(pages: readonly number[]): Promise<Uint8Array>;
  /** Whether a page extracted so far had links, comments or form fields, which are not copied. */
  annotationsDropped(): boolean;
}

/**
 * Opens each PDF when the first page of it is wanted and lets go of it after the last: a job may be
 * hundreds of files of one payslip each, or one file that every payslip comes out of. `payslips` are the
 * pages of each file that will be extracted, once.
 *
 * Whose a page is was found in one file, and the page of another would be somebody else's payslip. So a
 * file that is not to the byte the one that was read is refused, with 'changed-file'. Whatever goes wrong
 * with a file, the error says which one it was.
 */
export function createPageSource(files: BuildRequest['files'], payslips: readonly (readonly number[])[]): PageSource {
  const places = files.flatMap(({ pageCount }, file) => Array.from({ length: pageCount }, (_, page) => ({ file, page })));
  const filesOf = (pages: readonly number[]): Set<number> => new Set(pages.map((page) => places[page].file));
  const usesLeft = files.map(() => 0);
  for (const pages of payslips) for (const file of filesOf(pages)) usesLeft[file]++;

  const open = new Map<number, SplitSource>();
  const sourceOf = async (index: number): Promise<SplitSource> => {
    let source = open.get(index);
    if (source !== undefined) return source;
    const { name, pdf, pageCount, digest } = files[index];
    let bytes: Uint8Array;
    try {
      bytes = new Uint8Array(await pdf.arrayBuffer());
    } catch (error) {
      throw new PayslipError('changed-file', `${name} can no longer be read.`, { cause: error });
    }
    if (digestOf(bytes) !== digest) throw new PayslipError('changed-file', `${name} is not the file it was when it was read.`);
    checkIsPdf(bytes);
    source = await openSplitSource(bytes);
    if (source.pageRefs.length !== pageCount) {
      throw new PayslipError('assignment-mismatch', `${name} does not have the ${pageCount} pages it had when it was read.`);
    }
    open.set(index, source);
    return source;
  };

  const failed = (file: number, error: unknown): PayslipError =>
    error instanceof PayslipError
      ? new PayslipError(error.code, error.message, { cause: error, file })
      : new PayslipError('not-split', `${files[file].name} could not be split.`, { cause: error, file });

  let annotationsDropped = false;
  return {
    annotationsDropped: () => annotationsDropped,
    async extract(pages) {
      const output = await PDFDocument.create();
      // The pages are ascending, so those of one file are neighbours, and are copied together: what
      // they share, such as a font, is then in the payslip once.
      for (const file of filesOf(pages)) {
        const own = pages.filter((page) => places[page].file === file).map((page) => places[page].page);
        try {
          const source = await sourceOf(file);
          await source.copyTo(output, own);
          annotationsDropped ||= own.some(source.hasAnnotations);
        } catch (error) {
          throw failed(file, error);
        }
        if (--usesLeft[file] === 0) open.delete(file);
      }
      // Classic cross-reference tables rather than object streams: a few hundred bytes more, read
      // by every viewer however old. Pauses between objects are for a page's main thread.
      return output.save({ useObjectStreams: false, objectsPerTick: Infinity });
    },
  };
}
