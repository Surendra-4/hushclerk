import { ZipError, openZip } from '@odt/zip';
import type { ZipArchive } from '@odt/zip';
import type { Mailbox, OpenProgress } from '../model';
import { OlmError } from './error';
import { looksLikeOlm, readLayout } from './layout';
import { OlmMailbox } from './mailbox';

export { OlmError } from './error';
export type { OlmErrorCode } from './error';

async function openArchive(file: Blob): Promise<ZipArchive> {
  try {
    return await openZip(file);
  } catch (error) {
    if (!(error instanceof ZipError)) throw error;
    // A file that starts like an archive but has lost its end is a real export cut short, the
    // usual fate of a multi-gigabyte file copied or downloaded incompletely.
    throw error.code === 'truncated'
      ? new OlmError('damaged', error.message, { cause: error })
      : new OlmError('not-olm', 'Not an Outlook for Mac archive', { cause: error });
  }
}

/**
 * Opens an Outlook for Mac archive (.olm) as a mailbox of accounts, folders and messages.
 *
 * Only the archive's directory is read, so opening takes about as long for gigabytes as for
 * kilobytes: folders and their message counts come from entry names. Messages are parsed when
 * `list` or `message` asks for them, and attachment bytes are read when `attachment` does.
 * `onProgress` counts archive entries.
 *
 * Rejects with an OlmError: `not-olm` for anything that is not such an archive, `damaged` for one
 * cut short, `no-mail` for one that holds contacts or calendars but no mail folders.
 */
export async function openOlm(file: Blob, onProgress?: (progress: OpenProgress) => void): Promise<Mailbox> {
  const archive = await openArchive(file);
  const layout = readLayout(archive.entries, onProgress);
  if (layout.folders.length === 0) {
    throw looksLikeOlm(archive.entries)
      ? new OlmError('no-mail', 'The archive holds no mail folders')
      : new OlmError('not-olm', 'Not an Outlook for Mac archive');
  }
  return new OlmMailbox(archive, layout);
}
