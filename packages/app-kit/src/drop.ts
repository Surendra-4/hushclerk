import { isClutter, sortByPath } from './intake-file';
import type { IntakeFile } from './intake-file';

export interface DroppedFiles {
  /** Every file that was dropped, including those inside dropped folders, sorted by path. */
  files: IntakeFile[];
  /**
   * Paths of dropped folders, and of files and folders inside them, that the browser could not read
   * (no permission, a broken shortcut, a file deleted meanwhile). What lies under such a folder is
   * missing from `files`. A file dropped by itself is never listed here: like one picked in the
   * file dialog it is handed over unread, and it is the reading that fails.
   */
  unreadable: string[];
}

const isFileEntry = (entry: FileSystemEntry): entry is FileSystemFileEntry => entry.isFile;
const isFolderEntry = (entry: FileSystemEntry): entry is FileSystemDirectoryEntry => entry.isDirectory;

const fileOf = (entry: FileSystemFileEntry): Promise<File> =>
  new Promise((resolve, reject) => entry.file(resolve, reject));

const nextBatch = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> =>
  new Promise((resolve, reject) => reader.readEntries(resolve, reject));

async function collectFile(entry: FileSystemFileEntry, path: string, into: DroppedFiles): Promise<void> {
  try {
    into.files.push({ file: await fileOf(entry), path });
  } catch {
    into.unreadable.push(path);
  }
}

async function collectFolder(entry: FileSystemDirectoryEntry, path: string, into: DroppedFiles): Promise<void> {
  const reader = entry.createReader();
  try {
    // A folder comes in batches (Chrome hands out 100 names at a time); an empty batch ends it.
    for (let batch = await nextBatch(reader); batch.length > 0; batch = await nextBatch(reader)) {
      await collectEntries(batch, `${path}/`, into);
    }
  } catch {
    into.unreadable.push(path);
  }
}

async function collectEntries(entries: FileSystemEntry[], folder: string, into: DroppedFiles): Promise<void> {
  const kept = entries.filter((entry) => !isClutter(entry.name, entry.isDirectory));
  await Promise.all(kept.filter(isFileEntry).map((entry) => collectFile(entry, folder + entry.name, into)));
  // One subfolder after another: descending into all of them at once would start thousands of
  // reads together in a wide tree.
  for (const entry of kept.filter(isFolderEntry)) await collectFolder(entry, folder + entry.name, into);
}

/**
 * Collects what a drop carries: the dropped files, and for dropped folders every file below them,
 * each with its path from the dropped item down. System clutter is left out.
 *
 * Call it from the drop handler itself, before any `await`: the browser empties the DataTransfer
 * when the handler returns. Never rejects; what a dropped folder holds that could not be read is
 * listed in `unreadable`.
 * Takes `event.dataTransfer` as it is typed, null included (an event made by a script).
 */
export async function filesFromDataTransfer(dataTransfer: DataTransfer | null): Promise<DroppedFiles> {
  const dropped: DroppedFiles = { files: [], unreadable: [] };
  const folders: FileSystemDirectoryEntry[] = [];
  for (const item of dataTransfer?.items ?? []) {
    if (item.kind !== 'file') continue;
    const entry = item.webkitGetAsEntry();
    if (entry !== null && isFolderEntry(entry)) {
      folders.push(entry);
      continue;
    }
    // Only a folder needs its entry. A file is taken from the item itself: one that is not on disk
    // has no entry in Chrome, and Safari hands out an entry that then finds no file, as it also
    // does for a file whose name starts with a dot.
    const file = item.getAsFile();
    if (file !== null && !isClutter(file.name, false)) dropped.files.push({ file, path: file.name });
  }
  await collectEntries(folders, '', dropped);
  sortByPath(dropped.files);
  dropped.unreadable.sort();
  return dropped;
}
