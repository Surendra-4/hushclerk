import type { Match, Rule } from '@odt/replace';
import { counted, formatCount, listed } from '../../ui/format-count';
import type { Sample } from '../../ui/sample';

/** For a visitor without files at hand: one of each kind the tool takes. */
export const SAMPLE: Sample = {
  label: 'Try sample files',
  files: ['Sample agreement.docx', 'Sample presentation.pptx', 'Sample price list.xlsx'],
};

/** What there is to change in the sample files: the two examples the page gives. */
export const SAMPLE_CHANGES: readonly Pick<Rule, 'find' | 'replace'>[] = [
  { find: 'Acme Pvt Ltd', replace: 'Nova Technologies' },
  { find: 'FY 2025-26', replace: 'FY 2026-27' },
];

const matches = (count: number): string => counted(count, 'match', 'matches');

/** What a finished preview found: "412 matches in 97 of 130 files". */
export function foundSentence(matchCount: number, filesWithMatches: number, files: number): string {
  if (matchCount === 0) return `No matches in ${counted(files, 'file')}`;
  if (files === 1) return `${matches(matchCount)} in 1 file`;
  if (filesWithMatches === files) {
    return `${matches(matchCount)} in ${files === 2 ? 'both' : `all ${formatCount(files)}`} files`;
  }
  return `${matches(matchCount)} in ${formatCount(filesWithMatches)} of ${formatCount(files)} files`;
}

/** What a preview has found before every file has been checked: "120 matches in 30 of the 37 files checked so far". */
export function foundSoFarSentence(matchCount: number, filesWithMatches: number, checked: number): string {
  if (matchCount === 0) return `No matches in the ${counted(checked, 'file')} checked so far`;
  return `${matches(matchCount)} in ${formatCount(filesWithMatches)} of the ${counted(checked, 'file')} checked so far`;
}

/** What pressing "Replace and download" will do: "97 files will change". */
export function willChangeSentence(files: number): string {
  return `${counted(files, 'file')} will change`;
}

/** What a finished job did: "412 replacements in 97 files". */
export function replacedSentence(replacements: number, files: number): string {
  return `${counted(replacements, 'replacement')} in ${counted(files, 'file')}`;
}

/** A finished job as the visitor is told about it: what the ZIP holds, and which files it could not change. */
export function doneSentence(
  job: { replacements: number; files: number; failed: readonly string[] },
  reports: { changes: string; notChanged: string | null },
): string {
  const { replacements, files, failed } = job;
  const { changes, notChanged } = reports;
  const sentences = [`It holds ${replacedSentence(replacements, files)}, and ${changes}, which lists each one.`];
  if (failed.length > 0) sentences.push(`${counted(failed.length, 'file')} could not be changed: ${listed(failed)}.`);
  if (notChanged !== null) sentences.push(`What was left as it was, and why, is in ${notChanged}.`);
  return sentences.join(' ');
}

/** The engine gives about this much text on each side of a match; a side this long was cut. */
const CONTEXT_LENGTH = 60;

/** How much of the text before a match a row shows, so that the match itself stays in view. */
const LEAD_IN_LENGTH = 32;

/**
 * The end of the text before a match, from a word's start where there is one, marked with an
 * ellipsis when text was left out.
 */
export function leadIn(before: string): string {
  if (before.length <= LEAD_IN_LENGTH) return before;
  const tail = before.slice(-LEAD_IN_LENGTH);
  const space = tail.indexOf(' ');
  // A space that is the last character is the one before the match, and stays.
  return `…${space < 0 || space === tail.length - 1 ? tail : tail.slice(space + 1)}`;
}

/** The text after a match, marked with an ellipsis when the engine cut it short. */
export function leadOut(after: string): string {
  return after.length < CONTEXT_LENGTH ? after : `${after.trimEnd()}…`;
}

/** A break inside a paragraph, however the document wrote it. */
const LINE_BREAK = /\r\n?|[\n\v\f\u2028\u2029]/;

/**
 * Found text as the lines it was written on. A phrase typed with a space also finds the same
 * phrase broken by hand across lines; on one row of a list that break would look like the space,
 * so the screen marks it between the pieces.
 */
export function linesOf(text: string): string[] {
  return text.split(LINE_BREAK);
}

/**
 * What a visitor should know about a match beyond its text, as short sentences. They are kept
 * quiet: none of them is a warning.
 */
export function matchNotes(match: Pick<Match, 'found' | 'mixedFormatting' | 'occurrences'>): string[] {
  const notes: string[] = [];
  // What changes the document most comes first: a narrow screen shows the start of the line only.
  const breaks = linesOf(match.found).length - 1;
  if (breaks > 0) notes.push(breaks === 1 ? 'The line break is removed.' : 'The line breaks are removed.');
  if (match.occurrences > 1) notes.push(`Changes ${counted(match.occurrences, 'cell')}.`);
  if (match.mixedFormatting) notes.push('Takes the formatting of its first character.');
  return notes;
}
