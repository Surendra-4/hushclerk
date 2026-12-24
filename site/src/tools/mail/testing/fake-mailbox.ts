import type { AttachmentInfo, MailAddress, MailFolder, MailMessage, MailSummary, Mailbox } from '@odt/mail/model';

/** A message for a `FakeMailbox`. Whatever is left out takes a plain default. */
export interface FakeMessage {
  subject?: string;
  from?: MailAddress | null;
  date?: Date | null;
  text?: string | null;
  html?: string | null;
  /** Each attachment's name and bytes. */
  attachments?: { fileName: string; data: Uint8Array<ArrayBuffer> }[];
  /** Makes reading the whole message fail, as a damaged one does. Its row still lists. */
  damaged?: boolean;
}

export interface FakeFolder {
  name: string;
  /** Position of the parent folder in the list; top-level without one. */
  parent?: number;
  messages?: FakeMessage[];
}

class Damaged extends Error {
  override readonly name = 'FakeError';
  readonly code = 'damaged';
}

/**
 * A mailbox held in memory, for tests of the code that sits between the readers and the screen.
 * Folder ids are "f0", "f1" and so on; message ids are "m0", "m1" and so on across the whole
 * mailbox, in folder order. `calls` records what was asked of it.
 */
export class FakeMailbox implements Mailbox {
  readonly format: Mailbox['format'];
  readonly folders: MailFolder[];
  readonly messageCount: number;
  readonly calls: string[] = [];
  private readonly messages: { folderId: string; fake: FakeMessage }[] = [];
  private readonly members = new Map<string, number[]>();

  constructor(folders: FakeFolder[], format: Mailbox['format'] = 'olm') {
    this.format = format;
    this.folders = folders.map((folder, index) => {
      const id = `f${index}`;
      const members = (folder.messages ?? []).map((fake) => this.messages.push({ folderId: id, fake }) - 1);
      this.members.set(id, members);
      return {
        id,
        name: folder.name,
        parentId: folder.parent === undefined ? null : `f${folder.parent}`,
        messageCount: members.length,
      };
    });
    this.messageCount = this.messages.length;
  }

  async list(folderId: string, offset: number, limit: number): Promise<MailSummary[]> {
    this.calls.push(`list ${folderId} ${offset} ${limit}`);
    return (this.members.get(folderId) ?? []).slice(offset, offset + limit).map((message) => this.summary(message));
  }

  async message(id: string): Promise<MailMessage> {
    this.calls.push(`message ${id}`);
    const { fake } = this.entry(id);
    if (fake.damaged === true) throw new Damaged(`Message ${id} cannot be read`);
    return {
      ...this.summary(Number(id.slice(1))),
      cc: [],
      bcc: [],
      replyTo: [],
      messageId: `<${id}@fake.example>`,
      inReplyTo: null,
      references: [],
      text: fake.text === undefined ? `Body of ${id}\n` : fake.text,
      html: fake.html ?? null,
      attachments: (fake.attachments ?? []).map(
        ({ fileName, data }, index): AttachmentInfo => ({
          id: String(index),
          fileName,
          contentType: 'application/octet-stream',
          size: data.length,
          inline: false,
          contentId: null,
        }),
      ),
    };
  }

  async attachment(messageId: string, attachmentId: string): Promise<Blob> {
    this.calls.push(`attachment ${messageId} ${attachmentId}`);
    const attachment = this.entry(messageId).fake.attachments?.[Number(attachmentId)];
    if (attachment === undefined) throw new Error(`Message ${messageId} has no attachment ${attachmentId}`);
    return new Blob([attachment.data]);
  }

  async source(): Promise<null> {
    return null;
  }

  private entry(id: string): { folderId: string; fake: FakeMessage } {
    const entry = this.messages[Number(id.slice(1))];
    if (entry === undefined) throw new Error(`No message ${id}`);
    return entry;
  }

  private summary(message: number): MailSummary {
    const { folderId, fake } = this.messages[message];
    return {
      id: `m${message}`,
      folderId,
      subject: fake.subject ?? `Message ${message}`,
      from: fake.from === undefined ? { name: 'Sender', address: 'sender@example.com' } : fake.from,
      to: [{ name: 'Reader', address: 'reader@example.com' }],
      date: fake.date === undefined ? new Date(Date.UTC(2024, 2, 21, 14, 5)) : fake.date,
      attachmentCount: fake.attachments?.length ?? 0,
    };
  }
}
