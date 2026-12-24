import type { Mailbox } from '../model';
import { mapInBatches } from '../mime/batches';
import { messageFilesMailbox } from '../mime/message-files';
import type { MessageFile, MessageFileFormat } from '../mime/message-files';
import { CFB_SIGNATURE, isCompoundFile } from './cfb';
import { MsgError } from './error';
import { readMsg, summarizeMsg } from './message';

export { MsgError } from './error';
export type { MsgErrorCode } from './error';

const FILES_PROBED_AT_A_TIME = 32;

/**
 * Opens Outlook message files (.msg) as one mailbox: one message per file, in one folder, in the
 * order given. Only the first bytes of each file are read here, to check that it is a compound
 * file; each file is read whole when its row or its message is asked for. A message attached to
 * another comes out as a .msg file that this function opens in turn.
 * Rejects with MsgError, which names the file.
 */
export async function openMsgFiles(files: { name: string; blob: Blob }[]): Promise<Mailbox> {
  if (files.length === 0) throw new MsgError('empty', 'No files were given.');
  await mapInBatches(files, FILES_PROBED_AT_A_TIME, async (file) => {
    if (file.blob.size === 0) throw new MsgError('empty', `"${file.name}" is empty.`, file.name);
    const start = new Uint8Array(await file.blob.slice(0, CFB_SIGNATURE.length).arrayBuffer());
    if (!isCompoundFile(start)) throw notAMessage(file);
  });
  return messageFilesMailbox(files, MSG);
}

function notAMessage(file: MessageFile, cause?: unknown): MsgError {
  return new MsgError('not-msg', `"${file.name}" is not an Outlook message file.`, file.name, { cause });
}

/** Any failure to read a compound file that starts like one means the file is not what it should be. */
function failure(file: MessageFile, error: unknown): MsgError {
  if (error instanceof MsgError && error.code === 'not-msg') return notAMessage(file, error);
  return new MsgError('damaged', `"${file.name}" is damaged and cannot be read.`, file.name, { cause: error });
}

const MSG: MessageFileFormat = {
  format: 'msg',

  async summarize(file) {
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    try {
      return await summarizeMsg(bytes);
    } catch {
      return null;
    }
  },

  async parse(file) {
    const bytes = new Uint8Array(await file.blob.arrayBuffer());
    try {
      const mail = await readMsg(bytes);
      // Attachments are read from the file when they are asked for, so damage can show that late.
      const content = (index: number): BlobPart => {
        try {
          return mail.content(index);
        } catch (error) {
          throw failure(file, error);
        }
      };
      return { ...mail, content };
    } catch (error) {
      throw failure(file, error);
    }
  },

  source() {
    return null;
  },

  notFound(message) {
    return new MsgError('not-found', message);
  },
};
