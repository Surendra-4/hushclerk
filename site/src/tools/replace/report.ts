import type { OutputFile } from '@odt/app-kit';
import type { Match } from '@odt/replace';
import type { FileResult, Note } from './preview';

/** The two reports that travel with the changed files. */
export const CHANGES_NAME = 'changes.csv';
export const NOT_CHANGED_NAME = 'not-changed.csv';

export const CHANGES_HEADERS = ['File', 'Where', 'Found', 'Replaced with'];
export const NOT_CHANGED_HEADERS = ['File', 'Reason'];

export type ChangeRow = [file: string, where: string, found: string, replacedWith: string];
export type NotChangedRow = [file: string, reason: string];

const NO_MATCHES = 'No matches were found in this file.';

/** In the engine's own form for text it leaves alone, so that the report reads as one list. */
const switchedOff = (match: Match): string =>
  `"${match.found}" in ${match.where.label} was left unchanged: it was switched off in the preview.`;

/** What is known about one file when a job ends. */
export interface FileFate {
  path: string;
  /** Why the file was never taken: its name is not that of a Word, PowerPoint or Excel file. */
  refusal?: Note;
  /** What the preview found. */
  result?: FileResult;
  /** Ids of the matches the visitor switched off. */
  off?: ReadonlySet<number>;
  /** What the engine reported when it wrote the changes, for a file the job changed. */
  applied?: FileResult;
  /** Why the file was left out of the job although it has matches: the free limit, or a failure while writing. */
  leftOut?: string;
}

/** One file's lines in the two reports. */
export interface FileOutcome {
  path: string;
  /** The matches that were written. */
  written: readonly Match[];
  /** Why the file, or something in it, is as it was; one sentence each. */
  reasons: readonly string[];
}

/**
 * Accounts for a file: every match written, and a reason for everything that was not. A file
 * with nothing written always gets at least one reason, so that no file goes unexplained.
 */
export function outcomeOf({ path, refusal, result, off, applied, leftOut }: FileFate): FileOutcome {
  if (refusal !== undefined) return { path, written: [], reasons: [refusal.message] };
  if (leftOut !== undefined) return { path, written: [], reasons: [leftOut] };
  // What the engine said last: when the changes were written if they were, else in the preview.
  const last = applied ?? result;
  if (last === undefined) return { path, written: [], reasons: [] };

  const isOff = (match: Match): boolean => off?.has(match.id) ?? false;
  const written = applied === undefined ? [] : applied.matches.filter((match) => !isOff(match));
  const reasons = [
    // A broken signature is a caution about a file that did change, not a reason one did not.
    ...last.notes.filter((note) => note.code !== 'signed').map((note) => note.message),
    ...last.matches.filter(isOff).map(switchedOff),
  ];
  if (written.length === 0 && reasons.length === 0) reasons.push(NO_MATCHES);
  return { path, written, reasons };
}

/** The lines of changes.csv: one for every match written. */
export function changeRows(outcomes: readonly FileOutcome[]): ChangeRow[] {
  return outcomes.flatMap(({ path, written }) =>
    written.map((match): ChangeRow => [path, match.where.label, match.found, match.replacement]),
  );
}

/** The lines of not-changed.csv: one for every reason a file, or something in it, was left as it was. */
export function notChangedRows(outcomes: readonly FileOutcome[]): NotChangedRow[] {
  return outcomes.flatMap(({ path, reasons }) => reasons.map((reason): NotChangedRow => [path, reason]));
}

/** Windows and macOS take names that differ only in capitals, or in how an accent is stored, for one file. */
const folded = (name: string): string => name.normalize('NFC').toLowerCase();

/** "Letters/offer.docx" numbered 2 is "Letters/offer (2).docx". */
function numbered(path: string, copy: number): string {
  const dot = path.lastIndexOf('.');
  const hasEnding = dot > path.lastIndexOf('/') + 1;
  const stem = hasEnding ? path.slice(0, dot) : path;
  return `${stem} (${copy})${hasEnding ? path.slice(dot) : ''}`;
}

/**
 * A name for each path that no earlier one and none of `reserved` has, position for position.
 * Two files of the same name can be added from different folders; in one archive the later one is
 * numbered, as a file manager numbers a copy.
 */
export function uniqueNames(paths: readonly string[], reserved: readonly string[] = []): string[] {
  const taken = new Set(reserved.map(folded));
  return paths.map((path) => {
    let name = path;
    for (let copy = 2; taken.has(folded(name)); copy++) name = numbered(path, copy);
    taken.add(folded(name));
    return name;
  });
}

/** A listed file as a job left it. */
export interface BundleFile {
  path: string;
  /** The file as it was added. */
  original: Blob;
  /** The rewritten file, when the job changed it. */
  changed?: Blob;
}

/**
 * What a job hands over, to an archive or to a folder: the changed files under the paths they were
 * added with, the unchanged ones as well when `withUnchanged`, and the reports last. The reports
 * keep their names; a file that would share a name with anything before it is numbered.
 */
export function bundleOf(
  files: readonly BundleFile[],
  reports: readonly OutputFile[],
  withUnchanged: boolean,
): OutputFile[] {
  const included = files.flatMap(({ path, original, changed }) => {
    const data = changed ?? (withUnchanged ? original : undefined);
    return data === undefined ? [] : [{ path, data }];
  });
  const names = uniqueNames(
    included.map(({ path }) => path),
    reports.map(({ name }) => name),
  );
  return [...included.map(({ data }, index) => ({ name: names[index], data })), ...reports];
}
