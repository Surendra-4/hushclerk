import type { AnalysedFile, AnalyseRequest, PayslipAnalysis, RunOptions } from './api';
import { assignPages } from './assign';
import type { PageEvidence } from './evidence';
import { foldText } from './fold';
import { createIdMatcher } from './id-matcher';
import { createNameMatcher } from './name-matcher';
import { createCheckpoint } from './pace';
import { readRoster } from './roster';

const LETTERS_ONLY = /^[\p{L}\p{M}]+$/u;
/** How many times the analysis comes to each page, for its progress. */
const STEPS = 3;

/**
 * Says which employee each page of the job belongs to, why, and what a person should check before
 * building.
 *
 * - An ID matches as a whole token, whatever its case; "EMP 001" on the page is "emp001" on the list.
 *   An ID that is a number matches whatever zeros are printed in front: "0042" on the page is "42".
 * - A name matches whatever its case, punctuation and word order: "KUMAR, RAMESH" is Ramesh Kumar.
 * - With both on the list the ID decides and the name confirms.
 * - A page that identifies no one belongs to the employee before it (a two-page payslip), unless it
 *   reads like a payslip itself or has no text; pages before the first match of a file stay unassigned.
 * - A page whose evidence is weaker than that of the other payslips, or contradicts itself, is left
 *   for a person to decide, and so are the payslips of someone who would get more than others do.
 *
 * The files are one payroll: what is usual, and what is odd, is measured over all of them together. No
 * page is taken for a continuation of the file before, nobody gets pages out of two files without a
 * person's word, and a file named after somebody else than its page matches is a doubt. The name of a
 * file never gives a page to anyone.
 *
 * Rejects with PayslipError, or with the signal's reason when aborted.
 */
export async function analysePayslips(request: AnalyseRequest, options: RunOptions = {}): Promise<PayslipAnalysis> {
  const checkpoint = createCheckpoint(options.signal);
  await checkpoint();

  const roster = readRoster(request.list);
  const matchIds = createIdMatcher(roster.ids);
  const matchNames = createNameMatcher(roster.names);

  const files: AnalysedFile[] = [];
  let firstPage = 0;
  for (const { name, reading } of request.files) {
    files.push({ name, pageCount: reading.texts.length, firstPage, digest: reading.digest });
    firstPage += reading.texts.length;
  }
  const texts = request.files.flatMap(({ reading }) => reading.texts);
  // Every page is come to three times: it is matched, given to somebody, and counted among their payslips.
  let steps = 0;
  const step = async (): Promise<void> => {
    await checkpoint();
    if (++steps % STEPS === 0) options.onProgress?.(steps / STEPS, texts.length);
  };
  const evidence: PageEvidence[] = [];
  for (const text of texts) {
    await step();
    const folded = foldText(text);
    evidence.push({
      ...matchIds(folded),
      names: matchNames(folded.words),
      wording:
        text.trim() === '' ? null : new Set(folded.words.map((word) => word.text).filter((word) => LETTERS_ONLY.test(word))),
    });
  }

  return { files, ...(await assignPages({ evidence, roster, files, texts, matchNames }, step)) };
}
