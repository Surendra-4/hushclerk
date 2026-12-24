import type { MailFolder, MailMessage, MailSummary, Mailbox } from '@odt/mail/model';
import { MailToolError } from '../errors';

/** One opened file of several, and the name its folders stand under. */
export interface MailboxPart {
  name: string;
  mailbox: Mailbox;
}

const MERGED_FOLDER_ID = 'messages';

/**
 * Ids of a joined mailbox name the file first: "2:" in front of the id the third file's own
 * mailbox uses. The folder that stands for a whole file is "file:2".
 */
const OWNED_ID = /^(\d+):([\s\S]*)$/;

function ownedId(part: number, id: string): string {
  return `${part}:${id}`;
}

function notFound(what: string, id: string): MailToolError {
  return new MailToolError('not-found', `No ${what} has the id "${id}"`);
}

abstract class SeveralMailboxes implements Mailbox {
  readonly format: Mailbox['format'];
  readonly messageCount: number;
  abstract readonly folders: readonly MailFolder[];
  protected readonly mailboxes: readonly Mailbox[];

  constructor(mailboxes: readonly Mailbox[]) {
    this.mailboxes = mailboxes;
    this.format = mailboxes[0].format;
    this.messageCount = mailboxes.reduce((total, mailbox) => total + mailbox.messageCount, 0);
  }

  abstract list(folderId: string, offset: number, limit: number): Promise<MailSummary[]>;

  /** The folder of the joined mailbox that stands for folder `folderId` of file `part`. */
  protected abstract folderIdOf(part: number, folderId: string): string;

  async message(id: string): Promise<MailMessage> {
    const { part, mailbox, own } = this.owner('message', id);
    const message = await mailbox.message(own);
    return { ...message, id, folderId: this.folderIdOf(part, message.folderId) };
  }

  async attachment(messageId: string, attachmentId: string): Promise<Blob> {
    const { mailbox, own } = this.owner('message', messageId);
    return mailbox.attachment(own, attachmentId);
  }

  async source(id: string): Promise<Blob | null> {
    const { mailbox, own } = this.owner('message', id);
    return mailbox.source(own);
  }

  /** The file an id belongs to, and the id as that file's own mailbox knows it. */
  protected owner(what: string, id: string): { part: number; mailbox: Mailbox; own: string } {
    const match = OWNED_ID.exec(id);
    const part = match === null ? -1 : Number(match[1]);
    const mailbox = this.mailboxes.at(part);
    if (match === null || mailbox === undefined) throw notFound(what, id);
    return { part, mailbox, own: match[2] };
  }

  protected summaries(part: number, rows: readonly MailSummary[]): MailSummary[] {
    return rows.map((row) => ({ ...row, id: ownedId(part, row.id), folderId: this.folderIdOf(part, row.folderId) }));
  }
}

class MailboxTree extends SeveralMailboxes {
  readonly folders: MailFolder[];

  constructor(parts: readonly MailboxPart[]) {
    super(parts.map((part) => part.mailbox));
    this.folders = parts.flatMap(({ name, mailbox }, part) => {
      const fileId = `file:${part}`;
      const own = mailbox.folders.map((folder) => ({
        ...folder,
        id: ownedId(part, folder.id),
        parentId: folder.parentId === null ? fileId : ownedId(part, folder.parentId),
      }));
      // A file that is a single folder needs no folder above it: that folder stands for the file.
      if (own.length === 1) return [{ ...own[0], name, parentId: null }];
      return [{ id: fileId, name, parentId: null, messageCount: 0 }, ...own];
    });
  }

  async list(folderId: string, offset: number, limit: number): Promise<MailSummary[]> {
    if (!this.folders.some((folder) => folder.id === folderId)) throw notFound('folder', folderId);
    // The folder that stands for a file with several folders holds no mail of its own.
    if (!OWNED_ID.test(folderId)) return [];
    const { part, mailbox, own } = this.owner('folder', folderId);
    return this.summaries(part, await mailbox.list(own, offset, limit));
  }

  protected folderIdOf(part: number, folderId: string): string {
    return ownedId(part, folderId);
  }
}

class MergedMessages extends SeveralMailboxes {
  readonly folders: MailFolder[];
  /** For each mailbox, the position of its first message in the one list. */
  private readonly starts: number[] = [];

  constructor(mailboxes: readonly Mailbox[]) {
    super(mailboxes);
    let total = 0;
    for (const mailbox of mailboxes) {
      this.starts.push(total);
      total += mailbox.folders[0].messageCount;
    }
    this.folders = [{ id: MERGED_FOLDER_ID, name: 'Messages', parentId: null, messageCount: total }];
  }

  async list(folderId: string, offset: number, limit: number): Promise<MailSummary[]> {
    if (folderId !== MERGED_FOLDER_ID) throw notFound('folder', folderId);
    const from = Math.max(0, offset);
    const to = from + Math.max(0, limit);
    const rows: MailSummary[] = [];
    for (const [part, mailbox] of this.mailboxes.entries()) {
      const [folder] = mailbox.folders;
      const start = Math.max(from, this.starts[part]);
      const end = Math.min(to, this.starts[part] + folder.messageCount);
      if (start >= end) continue;
      rows.push(...this.summaries(part, await mailbox.list(folder.id, start - this.starts[part], end - start)));
    }
    return rows;
  }

  protected folderIdOf(): string {
    return MERGED_FOLDER_ID;
  }
}

/**
 * Several opened files as one mailbox, each file a top-level folder named after it with the
 * file's own folders below. At least one part is needed.
 */
export function joinMailboxes(parts: readonly MailboxPart[]): Mailbox {
  return new MailboxTree(parts);
}

/**
 * Mailboxes of one folder each (loose message files of different kinds) as a single list: the
 * messages of the first, then those of the second, and so on. At least one mailbox is needed.
 */
export function mergeMessageLists(mailboxes: readonly Mailbox[]): Mailbox {
  return new MergedMessages(mailboxes);
}
