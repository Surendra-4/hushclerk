import type { IntakeFile } from '@odt/app-kit';
import { hasEnding } from './file-type';

/** A file the visitor added, marked with whether the tool takes its type. */
export interface OfferedFile extends IntakeFile {
  /** False for a file of a type the tool does not take: list it with the reason, do not drop it. */
  accepted: boolean;
}

/** Whether a file name ends in one of the extensions in `accept` (".docx"), whatever its capitals. */
export function hasAcceptedType(fileName: string, accept: readonly string[]): boolean {
  return hasEnding(fileName, ...accept);
}

/** Marks each file with whether its type is one of `accept`, keeping the order. */
export function markAccepted(files: readonly IntakeFile[], accept: readonly string[]): OfferedFile[] {
  return files.map(({ file, path }) => ({ file, path, accepted: hasAcceptedType(file.name, accept) }));
}
