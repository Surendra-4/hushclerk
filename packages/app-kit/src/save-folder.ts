import type { ZipInput } from '@odt/zip';
import { AppKitError } from './app-kit-error';

/**
 * A file to write: `name` is its path below the chosen folder, with forward slashes. The fields
 * are those of @odt/zip's ZipInput, so one stream of results can feed `saveToFolder` or `createZip`.
 */
export type OutputFile = Pick<ZipInput, 'name' | 'data'>;

/** The folder picker of the File System Access API. Only Chromium has it, and lib.dom leaves it out. */
interface FolderPickerHost {
  showDirectoryPicker(options: { mode: 'readwrite' }): Promise<FileSystemDirectoryHandle>;
}

const hasFolderPicker = (host: object): host is FolderPickerHost => 'showDirectoryPicker' in host;

/** Whether this browser can save into a folder the visitor picks. Elsewhere, offer a zip download. */
export function canSaveToFolder(): boolean {
  return hasFolderPicker(globalThis);
}

/**
 * Asks the visitor for a folder to save into, with permission to write there. Resolves with null
 * when they close the dialog or decline the permission.
 *
 * Browsers show the dialog only in answer to a click or key press, so call it from that handler,
 * before starting the work whose results will be saved.
 */
export async function pickSaveFolder(): Promise<FileSystemDirectoryHandle | null> {
  const host: object = globalThis;
  if (!hasFolderPicker(host)) {
    throw new TypeError('This browser has no folder picker; check canSaveToFolder() first');
  }
  try {
    return await host.showDirectoryPicker({ mode: 'readwrite' });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return null;
    throw error;
  }
}

/**
 * Writes each file into `folder` as it arrives, creating the subfolders its name calls for, and
 * resolves with the number written. Files are taken from `files` one at a time, so a source that
 * produces them on demand never holds more than one in memory. An existing file of the same name
 * is replaced.
 *
 * Rejects with AppKitError 'save-failed' at the first file that cannot be written (its `cause` is
 * the browser's error); files written before it stay.
 */
export async function saveToFolder(
  folder: FileSystemDirectoryHandle,
  files: Iterable<OutputFile> | AsyncIterable<OutputFile>,
): Promise<number> {
  const folders = new Map([['', folder]]);

  const folderAt = async (path: string): Promise<FileSystemDirectoryHandle> => {
    const known = folders.get(path);
    if (known !== undefined) return known;
    const cut = path.lastIndexOf('/');
    const parent = await folderAt(path.slice(0, Math.max(cut, 0)));
    const created = await parent.getDirectoryHandle(path.slice(cut + 1), { create: true });
    folders.set(path, created);
    return created;
  };

  const write = async ({ name, data }: OutputFile): Promise<void> => {
    const cut = name.lastIndexOf('/');
    const parent = await folderAt(name.slice(0, Math.max(cut, 0)));
    const handle = await parent.getFileHandle(name.slice(cut + 1), { create: true });
    const writable = await handle.createWritable();
    try {
      // lib.dom wants bytes over a plain ArrayBuffer; the browser itself turns shared memory down.
      await writable.write(data as Blob | Uint8Array<ArrayBuffer>);
      await writable.close();
    } catch (error) {
      // The browser writes to a temporary copy until close(); abort() removes that copy.
      await writable.abort().catch(() => undefined);
      throw error;
    }
  };

  let saved = 0;
  for await (const file of files) {
    try {
      await write(file);
    } catch (cause) {
      throw new AppKitError('save-failed', `Could not save "${file.name}"`, { cause });
    }
    saved++;
  }
  return saved;
}
