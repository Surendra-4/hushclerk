import type { MailFolder, MailMessage, MailSummary, Mailbox, OpenProgress } from '../model';
import { mapInBatches } from '../mime/batches';
import { parseMime } from '../mime/parse';
import { toMailMessage } from '../mime/parsed-mail';
import type { ParsedMail } from '../mime/parsed-mail';
import { headerSummary } from '../mime/summary';
import { MboxError } from './error';
import { unquotedMessage } from './from-quoting';
import { UNLABELLED_FOLDER_ID, labelFolderId, labelFolders } from './labels';
import { scanMbox } from './scan';
import type { MboxIndex } from './scan';

export { MboxError } from './error';
export type { MboxErrorCode } from './error';

/** Header blocks read at a time for a list. They are a few kilobytes each. */
const SUMMARIES_IN_FLIGHT = 32;

const WHOLE_MAILBOX_FOLDER_ID = 'all';

/**
 * Opens an mbox file of any size, such as a Google Takeout export. The file is read once, in
 * slices, to find its messages; after that only the messages asked for are read. `onProgress`
 * counts bytes.
 *
 * A Takeout mailbox is shown by its Gmail labels: one folder per label, and a message under each
 * label it has. Any other mailbox is one folder. Rejects with MboxError.
 */
export async function openMbox(file: Blob, onProgress?: (progress: OpenProgress) => void): Promise<Mailbox> {
  const index = await scanMbox(file, onProgress);
  return new MboxMailbox(file, index);
}

interface Layout {
  folders: MailFolder[];
  /** The messages of each folder, in file order; in step with `folders`. */
  members: Uint32Array[];
  /** For each label set, the folder a message with those labels is at home in: a position in `folders`. */
  homes: number[];
}

class MboxMailbox implements Mailbox {
  readonly format = 'mbox';
  readonly folders: readonly MailFolder[];
  readonly messageCount: number;
  private readonly file: Blob;
  private readonly index: MboxIndex;
  private readonly layout: Layout;
  /** The message parsed last, kept because its attachments are usually asked for next. */
  private last: { message: number; mail: ParsedMail } | null = null;

  constructor(file: Blob, index: MboxIndex) {
    this.file = file;
    this.index = index;
    this.layout = index.labelSets.length > 1 ? labelLayout(index) : flatLayout(index, file);
    this.folders = this.layout.folders;
    // Counted while indexing: a message under three labels is in three folders and is one message.
    this.messageCount = index.count;
  }

  async list(folderId: string, offset: number, limit: number): Promise<MailSummary[]> {
    const folder = this.folders.findIndex((candidate) => candidate.id === folderId);
    if (folder < 0) throw new MboxError('not-found', `No folder has the id "${folderId}".`);
    const from = Math.max(0, offset);
    const range = this.layout.members[folder].subarray(from, from + Math.max(0, limit));
    return mapInBatches(range, SUMMARIES_IN_FLIGHT, (message) => this.summary(message, folderId));
  }

  async message(id: string): Promise<MailMessage> {
    const message = this.messageNumber(id);
    const home = this.folders[this.layout.homes[this.index.labelSetOf[message]]];
    return toMailMessage(await this.parsed(message), id, home.id);
  }

  async attachment(messageId: string, attachmentId: string): Promise<Blob> {
    const mail = await this.parsed(this.messageNumber(messageId));
    const position = mail.attachments.findIndex((attachment) => attachment.id === attachmentId);
    if (position < 0) {
      throw new MboxError('not-found', `Message ${messageId} has no attachment with the id "${attachmentId}".`);
    }
    return new Blob([mail.content(position)], { type: mail.attachments[position].contentType });
  }

  async source(id: string): Promise<Blob> {
    return this.original(this.messageNumber(id));
  }

  private messageNumber(id: string): number {
    const message = /^\d+$/.test(id) ? Number(id) : -1;
    if (message < 0 || message >= this.index.count) {
      throw new MboxError('not-found', `No message has the id "${id}".`);
    }
    return message;
  }

  private async summary(message: number, folderId: string): Promise<MailSummary> {
    const { starts, ends, headerLengths, attachmentCounts } = this.index;
    const attachmentCount = attachmentCounts[message];
    const summary = await headerSummary(
      this.file.slice(starts[message], ends[message]),
      headerLengths[message],
      attachmentCount,
    );
    // A message whose headers cannot be read keeps its row, so the rest of the folder still lists.
    const unreadable = { subject: '', from: null, to: [], date: null, attachmentCount };
    return { id: String(message), folderId, ...(summary ?? unreadable) };
  }

  private async parsed(message: number): Promise<ParsedMail> {
    if (this.last?.message === message) return this.last.mail;
    const bytes = await (await this.original(message)).arrayBuffer();
    try {
      const mail = await parseMime(bytes);
      this.last = { message, mail };
      return mail;
    } catch (cause) {
      throw new MboxError('damaged', `Message ${message + 1} of the mailbox cannot be read.`, { cause });
    }
  }

  /** The message as it was before it was written into the mailbox. */
  private async original(message: number): Promise<Blob> {
    const start = this.index.starts[message];
    const end = this.index.ends[message];
    if (this.index.quoted[message] === 1) return unquotedMessage(this.file, start, end);
    return this.file.slice(start, end, 'message/rfc822');
  }
}

/** A mailbox without Gmail labels: every message in one folder, named after the file when it has a name. */
function flatLayout(index: MboxIndex, file: Blob): Layout {
  const name = file instanceof File ? file.name.replace(/\.[^.]+$/, '') : '';
  return {
    folders: [{ id: WHOLE_MAILBOX_FOLDER_ID, name: name || 'Mailbox', parentId: null, messageCount: index.count }],
    members: [Uint32Array.from({ length: index.count }, (_, message) => message)],
    homes: [0],
  };
}

/** One folder per Gmail label, and one more for the messages that have none. */
function labelLayout(index: MboxIndex): Layout {
  const messagesOfSet = new Uint32Array(index.labelSets.length);
  for (let message = 0; message < index.count; message++) messagesOfSet[index.labelSetOf[message]]++;

  const countOf = new Map<string, number>();
  index.labelSets.forEach((labels, set) => {
    for (const label of labels) countOf.set(label, (countOf.get(label) ?? 0) + messagesOfSet[set]);
  });

  const folders = labelFolders(countOf);
  if (messagesOfSet[0] > 0) {
    folders.push({ id: UNLABELLED_FOLDER_ID, name: 'No label', parentId: null, messageCount: messagesOfSet[0] });
  }

  const positionOf = new Map(folders.map((folder, position) => [folder.id, position]));
  // Lowest position first: a message is at home under Inbox rather than under a label of the user's.
  const foldersOfSet = index.labelSets.map((labels) =>
    (labels.length === 0 ? [UNLABELLED_FOLDER_ID] : labels.map(labelFolderId))
      .flatMap((id) => positionOf.get(id) ?? [])
      .sort((a, b) => a - b),
  );

  const members = folders.map((folder) => new Uint32Array(folder.messageCount));
  const filled = new Uint32Array(folders.length);
  for (let message = 0; message < index.count; message++) {
    for (const folder of foldersOfSet[index.labelSetOf[message]]) members[folder][filled[folder]++] = message;
  }

  return { folders, members, homes: foldersOfSet.map((positions) => positions[0]) };
}
