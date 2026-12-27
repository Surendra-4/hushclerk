import type { PdfReading, RunOptions } from './api';
import { createCheckpoint } from './pace';
import { PayslipError } from './payslip-error';
import { digestOf, readPdf } from './pdf-bytes';
import { openTextSource } from './pdf-text';
import { namedPeriods } from './period';
import { openSplitSource } from './split';

/** How many pages, from the first that has text, are searched for the pay period. */
const PERIOD_PAGES = 5;

/**
 * Reads one PDF of a job: the text of every page, and the pay periods the first pages name. It is read
 * once, whatever is then asked of it: `analysePayslips` works from what this returns.
 *
 * Rejects with PayslipError for a file that cannot be read or cannot be split, or with the signal's
 * reason when aborted. The other files of the job are read by calls of their own.
 */
export async function readPayrollPdf(pdf: Blob, options: RunOptions = {}): Promise<PdfReading> {
  const checkpoint = createCheckpoint(options.signal);
  await checkpoint();

  // The files will be cut with a different library than the one that reads the text. Opening the
  // PDF with it first refuses a file that cannot be split before anyone reviews its pages, and
  // comparing the two page lists means a page is never filed under the text of another.
  const bytes = await readPdf(pdf);
  const digest = await digestOf(bytes);
  await checkpoint();
  const { pageRefs } = await openSplitSource(bytes);
  const disagree = (): PayslipError =>
    new PayslipError('damaged', 'The page list of this PDF is damaged, so its pages cannot be told apart.');

  const texts: string[] = [];
  // The same bytes, so that the text is of the file that has the digest. They are not needed here any more.
  const source = await openTextSource(bytes);
  try {
    if (source.pageCount !== pageRefs.length) throw disagree();
    for (let index = 0; index < source.pageCount; index++) {
      await checkpoint();
      const { text, ref } = await source.page(index);
      if (ref !== null && (ref.num !== pageRefs[index].num || ref.gen !== pageRefs[index].gen)) throw disagree();
      texts.push(text);
      options.onProgress?.(index + 1, source.pageCount);
    }
  } finally {
    await source.close();
  }

  const firstPages = texts.filter((text) => text.trim() !== '').slice(0, PERIOD_PAGES);
  return { digest, texts, periods: namedPeriods(firstPages) };
}
