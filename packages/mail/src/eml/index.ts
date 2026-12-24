import type { Mailbox } from '../model';
import { mapInBatches } from '../mime/batches';
import { messageFilesMailbox } from '../mime/message-files';
import type { MessageFile, MessageFileFormat } from '../mime/message-files';
import { outlineOf } from '../mime/outline';
import { parseMime } from '../mime/parse';
import { headerSummary } from '../mime/summary';
import { EmlError } from './error';

export { EmlError } from './error';
export type { EmlErrorCode } from './error';

/** Enough of a file to see whether it begins with mail headers. */
const PROBE_BYTES = 1024;

const FILES_PROBED_AT_A_TIME = 32;

const latin1 = new TextDecoder('latin1');

/**
 * Opens saved email messages (.eml) as one mailbox: one message per file, in one folder, in the
 * order given. Only the first bytes of each file are read here, to check that it is a message;
 * everything else is read when it is asked for. Rejects with EmlError, which names the file.
 */
export async function openEmlFiles(files: { name: string; blob: Blob }[]): Promise<Mailbox> {
  if (files.length === 0) throw new EmlError('empty', 'No files were given.', null);
  const messages = await mapInBatches(files, FILES_PROBED_AT_A_TIME, messageIn);
  return messageFilesMailbox(messages, EML);
}

const EML: MessageFileFormat = {
  format: 'eml',

  async summarize(file) {
    const { headerLength, attachmentCount } = await outlineOf(file.blob);
    return headerSummary(file.blob, headerLength, attachmentCount);
  },

  async parse(file) {
    const bytes = await file.blob.arrayBuffer();
    try {
      return await parseMime(bytes);
    } catch (cause) {
      throw new EmlError('damaged', `"${file.name}" cannot be read as an email message.`, file.name, { cause });
    }
  },

  source(file) {
    return file.blob.slice(0, file.blob.size, 'message/rfc822');
  },

  notFound(message) {
    return new EmlError('not-found', message, null);
  },
};

/**
 * Checks that a file begins the way a message does and returns the message in it. That is the
 * file without what some programs put in front of the headers: a byte-order mark, empty lines,
 * or the "From " line of the mailbox the message was copied out of.
 */
async function messageIn(file: { name: string; blob: Blob }): Promise<MessageFile> {
  if (file.blob.size === 0) throw new EmlError('empty', `"${file.name}" is empty.`, file.name);
  const head = latin1.decode(await file.blob.slice(0, PROBE_BYTES).arrayBuffer());
  const preamble = /^(?:\xef\xbb\xbf)?[\r\n]*(?:From [^\n]*\n)?/.exec(head)?.[0] ?? '';
  // A header field: a name of printable ASCII, then a colon (RFC 5322 2.2).
  if (!/^[!-9;-~]+[ \t]*:/.test(head.slice(preamble.length))) {
    throw new EmlError('not-eml', `"${file.name}" is not an email message file.`, file.name);
  }
  return { name: file.name, blob: preamble === '' ? file.blob : file.blob.slice(preamble.length) };
}
