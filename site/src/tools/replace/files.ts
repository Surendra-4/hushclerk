import type { IntakeFile } from '@odt/app-kit';
import type { OfficeKind } from '@odt/replace';

/** The applications whose files the tool changes, in the order the screen lists them. */
const OFFICE_KINDS: readonly OfficeKind[] = ['word', 'powerpoint', 'excel'];

/** The name endings of the current formats, under the application that owns them. */
const ENDINGS: Readonly<Record<OfficeKind, readonly string[]>> = {
  word: ['docx', 'docm', 'dotx', 'dotm'],
  powerpoint: ['pptx', 'pptm', 'potx', 'potm', 'ppsx', 'ppsm'],
  excel: ['xlsx', 'xlsm', 'xltx', 'xltm'],
};

const KIND_BY_ENDING: ReadonlyMap<string, OfficeKind> = new Map(
  OFFICE_KINDS.flatMap((kind) => ENDINGS[kind].map((ending) => [ending, kind] as const)),
);

/** Every ending the tool takes, each with its dot, which is how a file dialog is told what to list. */
export const ACCEPT: readonly string[] = OFFICE_KINDS.flatMap((kind) => ENDINGS[kind].map((ending) => `.${ending}`));

/** A file the visitor added to the job. */
export interface JobFile {
  /** Stays with the file for as long as it is listed. */
  id: number;
  file: File;
  /** Where the file sat in what was added, with forward slashes: "Contracts/2024/lease.docx". */
  path: string;
  /** Null when the name does not end like a current Word, PowerPoint or Excel file: listed, and skipped. */
  kind: OfficeKind | null;
}

/** The ending of a file's name in small letters and without its dot; empty when the name has none. */
function nameEnding(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  return dot <= 0 ? '' : name.slice(dot + 1).toLowerCase();
}

/** The application a file belongs to, going by its name. */
export function officeKind(path: string): OfficeKind | null {
  return KIND_BY_ENDING.get(nameEnding(path)) ?? null;
}

/** A browser gives no full path, so the same name, size and date is as close as two files come to being one. */
const identity = (path: string, file: File): string => `${path}\n${file.size}\n${file.lastModified}`;

/**
 * `listed` followed by the files of `added` that are not there already. A file dropped twice is
 * listed once; two different files of the same name are both kept.
 */
export function withAdded(listed: readonly JobFile[], added: readonly IntakeFile[]): JobFile[] {
  const files = [...listed];
  const seen = new Set(listed.map(({ path, file }) => identity(path, file)));
  let id = listed.at(-1)?.id ?? 0;
  for (const { file, path } of added) {
    const key = identity(path, file);
    if (seen.has(key)) continue;
    seen.add(key);
    id += 1;
    files.push({ id, file, path, kind: officeKind(path) });
  }
  return files;
}

/**
 * Whether `added` are the visitor's own while the job holds the files of the `sample`. Theirs then take
 * the place of those, as another file does in the other tools: a job without a licence changes the
 * first few files only, and the sample files, which come first, would use that up.
 */
export function replacesSample(
  listed: readonly JobFile[],
  added: readonly IntakeFile[],
  sample: ReadonlySet<File>,
): boolean {
  return listed.some(({ file }) => sample.has(file)) && added.some(({ file }) => !sample.has(file));
}

export interface KindCount {
  /** Null counts the files that are none of the three. */
  kind: OfficeKind | null;
  count: number;
}

/** How many files there are of each kind, leaving out the kinds that have none. */
export function countByKind(files: readonly JobFile[]): KindCount[] {
  const kinds: readonly (OfficeKind | null)[] = [...OFFICE_KINDS, null];
  return kinds
    .map((kind) => ({ kind, count: files.filter((file) => file.kind === kind).length }))
    .filter(({ count }) => count > 0);
}
