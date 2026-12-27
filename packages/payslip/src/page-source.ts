import { PDFDocument } from 'pdf-lib';
import type { BuildRequest } from './api';
import { nameList } from './describe';
import { PayslipError } from './payslip-error';
import { checkIsPdf, digestOf } from './pdf-bytes';
import { openSplitSource } from './split';
import type { SplitSource } from './split';

/** The PDFs of a job, for cutting pages out of whichever they are in. */
export interface PageSource {
  /** Looks at every file that is wanted before any is cut, and names all that have changed in one error. */
  checkFiles(): Promise<void>;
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
 * with a file, the error says which one it was. A stop that `checkpoint` hears of is no fault of a file.
 */
export function createPageSource(
  files: BuildRequest['files'],
  payslips: readonly (readonly number[])[],
  checkpoint: () => Promise<void>,
): PageSource {
  const places = files.flatMap(({ pageCount }, file) => Array.from({ length: pageCount }, (_, page) => ({ file, page })));
  const filesOf = (pages: readonly number[]): Set<number> => new Set(pages.map((page) => places[page].file));
  const usesLeft = files.map(() => 0);
  for (const pages of payslips) for (const file of filesOf(pages)) usesLeft[file]++;

  const changed = (indexes: readonly number[], cause?: unknown): PayslipError => {
    const what = indexes.length === 1 ? 'is not the file it was' : 'are not the files they were';
    return new PayslipError('changed-file', `${nameList(indexes.map((index) => files[index].name))} ${what} when read.`, {
      cause,
      files: indexes,
    });
  };
  /** The bytes of a file, if they are the ones that were read. */
  const bytesOf = async (index: number): Promise<Uint8Array<ArrayBuffer>> => {
    const { pdf, digest } = files[index];
    let bytes: Uint8Array<ArrayBuffer>;
    try {
      bytes = new Uint8Array(await pdf.arrayBuffer());
    } catch (error) {
      throw changed([index], error);
    }
    if ((await digestOf(bytes)) !== digest) throw changed([index]);
    return bytes;
  };

  const open = new Map<number, SplitSource>();
  const sourceOf = async (index: number): Promise<SplitSource> => {
    let source = open.get(index);
    if (source !== undefined) return source;
    const { name, pageCount } = files[index];
    const bytes = await bytesOf(index);
    // Looking at a big file takes long enough for a stop to be asked for, and opening it takes as long again.
    await checkpoint();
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
      ? new PayslipError(error.code, error.message, { cause: error, files: [file] })
      : new PayslipError('not-split', `${files[file].name} could not be split.`, { cause: error, files: [file] });

  let annotationsDropped = false;
  return {
    annotationsDropped: () => annotationsDropped,
    async checkFiles() {
      const wanted = [...files.keys()].filter((file) => usesLeft[file] > 0);
      // One file by itself is looked at as it is opened. Of several, none may change unsaid because another did.
      if (wanted.length < 2) return;
      const others: number[] = [];
      for (const file of wanted) {
        await checkpoint();
        await bytesOf(file).catch(() => others.push(file));
      }
      if (others.length > 0) throw changed(others);
    },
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
          await checkpoint();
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
