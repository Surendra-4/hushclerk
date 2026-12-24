import type { MailFolder } from '../model';
import { folderName, type NameRegistry } from './file-names';

/** Where a mail folder stands, for people and for the ZIP. */
export interface FolderPlace {
  /** The folder's names from the top, joined with "/", as its owner knows it. */
  label: string;
  /** The same path made of safe directory names, unique among their siblings. */
  path: string;
}

/** Joins a directory and a name inside the ZIP; the root directory is ''. */
export function zipPath(directory: string, name: string): string {
  return directory === '' ? name : `${directory}/${name}`;
}

/**
 * The place of every folder, by id. Folders come parents first; one whose parent is missing is
 * treated as a top-level folder. With a registry, directory names are claimed in it.
 */
export function folderPlaces(folders: readonly MailFolder[], names?: NameRegistry): Map<string, FolderPlace> {
  const places = new Map<string, FolderPlace>();
  for (const folder of folders) {
    const parent = folder.parentId === null ? undefined : places.get(folder.parentId);
    const directory = parent?.path ?? '';
    const name = folderName(folder.name);
    places.set(folder.id, {
      label: parent === undefined ? folder.name : `${parent.label}/${folder.name}`,
      path: zipPath(directory, names === undefined ? name : names.claim(directory, name, '')),
    });
  }
  return places;
}
