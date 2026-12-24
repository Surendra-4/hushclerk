import type {
  AttachmentInfo,
  MailAddress,
  MailFolder,
  MailMessage,
  MailSummary,
  Mailbox,
} from '../../../src/model';

/** An attachment of a fake message: its description, and its bytes or the error reading them gives. */
export interface FakeAttachment {
  fileName: string;
  contentType?: string;
  inline?: boolean;
  contentId?: string | null;
  data: Uint8Array<ArrayBuffer> | Blob | Error;
}

/** A message for the fake mailbox; whatever is left out takes a plain default. */
export interface FakeMessage {
  id?: string;
  subject?: string;
  from?: MailAddress | null;
  to?: MailAddress[];
  cc?: MailAddress[];
  bcc?: MailAddress[];
  replyTo?: MailAddress[];
  date?: Date | null;
  messageId?: string | null;
  inReplyTo?: string | null;
  references?: string[];
  text?: string | null;
  html?: string | null;
  attachments?: FakeAttachment[];
  /** The original source, for a mailbox format that keeps it. */
  source?: Uint8Array<ArrayBuffer> | Blob;
  /** Makes reading the message fail. */
  broken?: Error;
}

export interface FakeFolder {
  id?: string;
  name: string;
  parent?: string;
  messages?: FakeMessage[];
  /**
   * Ids of messages of other folders that this folder lists as well, after its own: the way a
   * Gmail message is found under each of its labels.
   */
  also?: string[];
  /** Makes listing the folder fail. */
  broken?: Error;
}

export function person(name: string, address: string): MailAddress {
  return { name, address };
}

/**
 * A Mailbox held in memory. It also records what the exporter asks of it: every call in order,
 * and how many reads were ever under way at the same time.
 */
export class FakeMailbox implements Mailbox {
  readonly format: Mailbox['format'];
  readonly folders: MailFolder[] = [];
  /** "message 3", "attachment 3/a1" and so on, in the order the calls were made. */
  readonly calls: string[] = [];
  /** The largest number of message or attachment reads that were pending together. */
  maxPending = 0;
  private pending = 0;
  private readonly messages = new Map<string, { folderId: string; fake: FakeMessage }>();
  private readonly byFolder = new Map<string, string[]>();
  private readonly brokenFolders = new Map<string, Error>();

  constructor(folders: FakeFolder[], format: Mailbox['format'] = 'olm') {
    this.format = format;
    let nextMessage = 1;
    folders.forEach((folder, index) => {
      const id = folder.id ?? `f${index + 1}`;
      const ids = (folder.messages ?? []).map((fake) => {
        const messageId = fake.id ?? `m${nextMessage}`;
        nextMessage++;
        this.messages.set(messageId, { folderId: id, fake });
        return messageId;
      });
      ids.push(...(folder.also ?? []));
      this.byFolder.set(id, ids);
      if (folder.broken !== undefined) this.brokenFolders.set(id, folder.broken);
      this.folders.push({ id, name: folder.name, parentId: folder.parent ?? null, messageCount: ids.length });
    });
  }

  get messageCount(): number {
    return this.messages.size;
  }

  /** The id of every message, once, in the order the folders first list them. */
  get ids(): string[] {
    return [...new Set([...this.byFolder.values()].flat())];
  }

  async list(folderId: string, offset: number, limit: number): Promise<MailSummary[]> {
    this.calls.push(`list ${folderId} ${offset}`);
    const broken = this.brokenFolders.get(folderId);
    if (broken !== undefined) throw broken;
    const ids = this.byFolder.get(folderId) ?? [];
    return ids.slice(offset, offset + limit).map((id) => this.summary(id));
  }

  message(id: string): Promise<MailMessage> {
    this.calls.push(`message ${id}`);
    return this.slowly(() => {
      const { fake } = this.entry(id);
      if (fake.broken !== undefined) throw fake.broken;
      return {
        ...this.summary(id),
        cc: fake.cc ?? [],
        bcc: fake.bcc ?? [],
        replyTo: fake.replyTo ?? [],
        messageId: fake.messageId === undefined ? `<${id}@fake.example>` : fake.messageId,
        inReplyTo: fake.inReplyTo ?? null,
        references: fake.references ?? [],
        text: fake.text === undefined ? `Body of ${id}\n` : fake.text,
        html: fake.html ?? null,
        attachments: (fake.attachments ?? []).map((attachment, index): AttachmentInfo => ({
          id: `a${index + 1}`,
          fileName: attachment.fileName,
          contentType: attachment.contentType ?? 'application/octet-stream',
          size: attachment.data instanceof Error ? null : attachment.data instanceof Blob ? attachment.data.size : attachment.data.length,
          inline: attachment.inline ?? false,
          contentId: attachment.contentId ?? null,
        })),
      };
    });
  }

  attachment(messageId: string, attachmentId: string): Promise<Blob> {
    this.calls.push(`attachment ${messageId}/${attachmentId}`);
    return this.slowly(() => {
      const data = this.entry(messageId).fake.attachments?.[Number(attachmentId.slice(1)) - 1]?.data;
      if (data === undefined) throw new Error(`No attachment ${attachmentId} in ${messageId}`);
      if (data instanceof Error) throw data;
      return data instanceof Blob ? data : new Blob([data]);
    });
  }

  async source(id: string): Promise<Blob | null> {
    this.calls.push(`source ${id}`);
    const { source } = this.entry(id).fake;
    if (source === undefined) return null;
    return source instanceof Blob ? source : new Blob([source]);
  }

  private entry(id: string): { folderId: string; fake: FakeMessage } {
    const entry = this.messages.get(id);
    if (entry === undefined) throw new Error(`No message ${id}`);
    return entry;
  }

  /** `folderId` is always the folder the message was defined in, also when another folder lists it. */
  private summary(id: string): MailSummary {
    const { folderId, fake } = this.entry(id);
    return {
      id,
      folderId,
      subject: fake.subject ?? `Message ${id}`,
      from: fake.from === undefined ? person('Sender', 'sender@example.com') : fake.from,
      to: fake.to ?? [person('Recipient', 'recipient@example.com')],
      date: fake.date === undefined ? new Date(Date.UTC(2024, 2, 21, 14, 5, 9)) : fake.date,
      attachmentCount: fake.attachments?.length ?? 0,
    };
  }

  /** Answers on a later turn of the event loop, as real readers do, and counts the reads under way. */
  private async slowly<T>(read: () => T): Promise<T> {
    this.pending++;
    this.maxPending = Math.max(this.maxPending, this.pending);
    try {
      await new Promise((resolve) => setImmediate(resolve));
      return read();
    } finally {
      this.pending--;
    }
  }
}
