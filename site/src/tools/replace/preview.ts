import type { FileIssue, Match } from '@odt/replace';
import type { JobFile } from './files';

/**
 * Something the visitor should know about a file. The engine's issues are notes; so are the
 * reasons the screen gives itself, which have no `code`.
 */
export interface Note {
  /** 'error' when the whole file was left out. */
  severity: FileIssue['severity'];
  /** One plain sentence. */
  message: string;
  code?: FileIssue['code'];
}

/** What a preview learned about one file. */
export interface FileResult {
  matches: readonly Match[];
  notes: readonly Note[];
}

/** Results by file id. */
export type Results = ReadonlyMap<number, FileResult>;

/** The matches a visitor switched off, as match ids by file id. */
export type SwitchedOff = ReadonlyMap<number, ReadonlySet<number>>;

const NOTHING_OFF: ReadonlySet<number> = new Set();

export interface Totals {
  /** Matches found, each counted once however many cells show it. */
  matches: number;
  filesWithMatches: number;
  /** Matches of each rule, by its position in the rules the preview ran with. */
  perRule: number[];
}

/** What a preview found across all files. */
export function totalsOf(results: Results, ruleCount: number): Totals {
  const totals: Totals = { matches: 0, filesWithMatches: 0, perRule: new Array<number>(ruleCount).fill(0) };
  for (const { matches } of results.values()) {
    if (matches.length === 0) continue;
    totals.matches += matches.length;
    totals.filesWithMatches += 1;
    for (const match of matches) totals.perRule[match.rule] += 1;
  }
  return totals;
}

/** Whether a file was left out whole: the engine could not open it, or it could not be read. */
function isLeftOut(result: FileResult): boolean {
  return result.notes.some((note) => note.severity === 'error');
}

/** How many of a file's matches are still switched on. */
export function keptCount(result: FileResult, off: ReadonlySet<number> = NOTHING_OFF): number {
  return off.size === 0 ? result.matches.length : result.matches.filter((match) => !off.has(match.id)).length;
}

/** The files a job changes, in the order they are listed: those with a match that is still switched on. */
export function filesToChange(files: readonly JobFile[], results: Results, off: SwitchedOff): JobFile[] {
  return files.filter((file) => {
    const result = results.get(file.id);
    return result !== undefined && keptCount(result, off.get(file.id)) > 0;
  });
}

/** `off` after the given matches of one file are switched on or off. */
export function withSwitched(off: SwitchedOff, fileId: number, matchIds: readonly number[], on: boolean): SwitchedOff {
  const ids = new Set(off.get(fileId));
  for (const id of matchIds) {
    if (on) ids.delete(id);
    else ids.add(id);
  }
  const next = new Map(off);
  if (ids.size === 0) next.delete(fileId);
  else next.set(fileId, ids);
  return next;
}

export interface FreeSplit<T> {
  /** The files this job changes. */
  now: T[];
  /** The files that wait for a licence. */
  held: T[];
}

/**
 * Divides the files a job would change at the free limit: without a licence the first `limit` of
 * them go through, in listed order, and the rest wait.
 */
export function atFreeLimit<T>(changing: readonly T[], limit: number, licensed: boolean): FreeSplit<T> {
  const cut = licensed ? changing.length : limit;
  return { now: changing.slice(0, cut), held: changing.slice(cut) };
}

export interface PreviewFilter {
  /** Positions of the rules whose matches to show; empty shows every rule's. */
  rules: ReadonlySet<number>;
  onlyWithMatches: boolean;
  /** Ids of the files whose matches are folded away. */
  collapsed: ReadonlySet<number>;
}

/**
 * Where a file stands in a preview. 'skipped' is a file left out whole, whether its name is not an
 * Office file's or the engine could not open it; why is listed under "Things to check".
 */
type FileState = 'waiting' | 'skipped' | 'none' | 'matches';

export interface FileRow {
  type: 'file';
  file: JobFile;
  state: FileState;
  /** The file's matches that pass the filter, which are the ones its rows show and its checkbox switches. */
  shown: readonly Match[];
  open: boolean;
}

export interface MatchRow {
  type: 'match';
  file: JobFile;
  match: Match;
}

export type PreviewRow = FileRow | MatchRow;

function stateOf(file: JobFile, result: FileResult | undefined): FileState {
  if (file.kind === null) return 'skipped';
  if (result === undefined) return 'waiting';
  if (isLeftOut(result)) return 'skipped';
  return result.matches.length > 0 ? 'matches' : 'none';
}

/**
 * The preview as one flat list for a windowed grid: a row for each file and, under an open file,
 * a row for each of its matches. A filter on rules also leaves out the files it empties.
 */
export function previewRows(files: readonly JobFile[], results: Results, filter: PreviewFilter): PreviewRow[] {
  const rows: PreviewRow[] = [];
  const hideEmpty = filter.onlyWithMatches || filter.rules.size > 0;
  for (const file of files) {
    const result = results.get(file.id);
    const matches = result?.matches ?? [];
    const shown = filter.rules.size === 0 ? matches : matches.filter((match) => filter.rules.has(match.rule));
    if (hideEmpty && shown.length === 0) continue;
    const open = shown.length > 0 && !filter.collapsed.has(file.id);
    rows.push({ type: 'file', file, state: stateOf(file, result), shown, open });
    if (open) for (const match of shown) rows.push({ type: 'match', file, match });
  }
  return rows;
}

export interface CheckItem {
  /** The file the note is about. */
  path: string;
  note: Note;
}

/**
 * Everything to list under "Things to check", in the order of the files: why a file was skipped
 * or could not be read, and what the engine left unchanged on purpose.
 */
export function thingsToCheck(
  files: readonly JobFile[],
  refusals: ReadonlyMap<number, Note>,
  results: Results,
): CheckItem[] {
  return files.flatMap(({ id, path }) => {
    const refusal = refusals.get(id);
    const notes = refusal === undefined ? (results.get(id)?.notes ?? []) : [refusal];
    return notes.map((note) => ({ path, note }));
  });
}
