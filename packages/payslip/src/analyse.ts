import type { AnalyseRequest, PayslipAnalysis, RunOptions } from './api';
import { assignPages } from './assign';
import type { PageEvidence } from './evidence';
import { foldText } from './fold';
import { createIdMatcher } from './id-matcher';
import { createNameMatcher } from './name-matcher';
import { createCheckpoint } from './pace';
import { PayslipError } from './payslip-error';
import { readPdf } from './pdf-bytes';
import { openTextSource } from './pdf-text';
import { suggestPeriod } from './period';
import { readRoster } from './roster';
import { openSplitSource } from './split';

/** How many pages, from the first that has text, are searched for the pay period. */
const PERIOD_PAGES = 5;
const LETTERS_ONLY = /^[\p{L}\p{M}]+$/u;

/**
 * Step one: reads the text of every page and says which employee each page belongs to, why, and
 * what a person should check before building.
 *
 * - An ID matches as a whole token, whatever its case; "EMP 001" on the page is "emp001" on the list.
 *   An ID that is a number matches whatever zeros are printed in front: "0042" on the page is "42".
 * - A name matches whatever its case, punctuation and word order: "KUMAR, RAMESH" is Ramesh Kumar.
 * - With both on the list the ID decides and the name confirms.
 * - A page that identifies no one belongs to the employee before it (a two-page payslip), unless it
 *   reads like a payslip itself or has no text; pages before the first match stay unassigned.
 * - A page whose evidence is weaker than that of the other payslips, or contradicts itself, is left
 *   for a person to decide, and so are the payslips of someone who would get more than others do.
 *
 * Rejects with PayslipError, or with the signal's reason when aborted.
 */
export async function analysePayslips(request: AnalyseRequest, options: RunOptions = {}): Promise<PayslipAnalysis> {
  const checkpoint = createCheckpoint(options.signal);
  await checkpoint();

  const roster = readRoster(request.list);
  const matchIds = createIdMatcher(roster.ids);
  const matchNames = createNameMatcher(roster.names);

  // The files will be cut with a different library than the one that reads the text. Opening the
  // PDF with it first refuses a file that cannot be split before anyone reviews its pages, and
  // comparing the two page lists means a page is never filed under the text of another.
  const { pageRefs } = await openSplitSource(await readPdf(request.pdf));
  const disagree = (): PayslipError =>
    new PayslipError('damaged', 'The page list of this PDF is damaged, so its pages cannot be told apart.');

  const evidence: PageEvidence[] = [];
  const firstPages: string[] = [];
  const source = await openTextSource(await readPdf(request.pdf));
  try {
    if (source.pageCount !== pageRefs.length) throw disagree();
    for (let index = 0; index < source.pageCount; index++) {
      await checkpoint();
      const { text, ref } = await source.page(index);
      if (ref !== null && (ref.num !== pageRefs[index].num || ref.gen !== pageRefs[index].gen)) throw disagree();
      const folded = foldText(text);
      const hasText = text.trim() !== '';
      evidence.push({
        ...matchIds(folded),
        names: matchNames(folded.words),
        wording: hasText ? new Set(folded.words.map((word) => word.text).filter((word) => LETTERS_ONLY.test(word))) : null,
      });
      if (hasText && firstPages.length < PERIOD_PAGES) firstPages.push(text);
      options.onProgress?.(index + 1, source.pageCount);
    }
  } finally {
    await source.close();
  }

  return { ...assignPages(evidence, roster), period: suggestPeriod(firstPages) };
}
