import type { MailFolder, MailMessage, MailSummary, Mailbox } from '../model';
import { mapInBatches } from './batches';
import { toMailMessage } from './parsed-mail';
import type { ParsedMail, ParsedSummary } from './parsed-mail';

const FOLDER_ID = 'messages';

/** Files summarised at a time for a list. Each may be read whole, so the number stays small. */
const SUMMARIES_IN_FLIGHT = 4;

/** A message file as it was picked: its name on disk and its content. */
export interface MessageFile {
  name: string;
  blob: Blob;
}

/** What a single-message file format brings to a mailbox of such files. */
export interface MessageFileFormat {
  format: 'eml' | 'msg';
  /** What a list row shows of the file; null when the file is too damaged to tell. */
  summarize(file: MessageFile): Promise<ParsedSummary | null>;
  /** The whole message. Rejects with the format's error when the file is damaged. */
  parse(file: MessageFile): Promise<ParsedMail>;
  /** The RFC 822 source, when the format is one. */
  source(file: MessageFile): Blob | null;
  /** The format's error for an id nothing answers to. */
  notFound(message: string): Error;
}

/**
 * A mailbox over loose message files: one message per file, all in one folder, in the order
 * given. Nothing is read until it is asked for. A file that cannot be read keeps its row in the
 * list, under its file name, so one bad file does not hide the others; opening it rejects.
 */
export function messageFilesMailbox(files: readonly MessageFile[], format: MessageFileFormat): Mailbox {
  return new MessageFilesMailbox(files, format);
}

class MessageFilesMailbox implements Mailbox {
  readonly format: 'eml' | 'msg';
  readonly folders: readonly MailFolder[];
  readonly messageCount: number;
  private readonly files: readonly MessageFile[];
  private readonly reader: MessageFileFormat;
  /** The message parsed last, kept because its attachments are usually asked for next. */
  private last: { file: number; mail: ParsedMail } | null = null;

  constructor(files: readonly MessageFile[], reader: MessageFileFormat) {
    this.format = reader.format;
    this.folders = [{ id: FOLDER_ID, name: 'Messages', parentId: null, messageCount: files.length }];
    this.messageCount = files.length;
    this.files = files;
    this.reader = reader;
  }

  async list(folderId: string, offset: number, limit: number): Promise<MailSummary[]> {
    if (folderId !== FOLDER_ID) throw this.reader.notFound(`No folder has the id "${folderId}".`);
    const from = Math.max(0, offset);
    const range = this.files.slice(from, from + Math.max(0, limit));
    return mapInBatches(range, SUMMARIES_IN_FLIGHT, async (file, index) => {
      const summary = await this.reader.summarize(file);
      const unreadable = { subject: file.name, from: null, to: [], date: null, attachmentCount: 0 };
      return { id: String(from + index), folderId, ...(summary ?? unreadable) };
    });
  }

  async message(id: string): Promise<MailMessage> {
    return toMailMessage(await this.parsed(this.fileNumber(id)), id, FOLDER_ID);
  }

  async attachment(messageId: string, attachmentId: string): Promise<Blob> {
    const mail = await this.parsed(this.fileNumber(messageId));
    const position = mail.attachments.findIndex((attachment) => attachment.id === attachmentId);
    if (position < 0) {
      throw this.reader.notFound(`Message ${messageId} has no attachment with the id "${attachmentId}".`);
    }
    return new Blob([mail.content(position)], { type: mail.attachments[position].contentType });
  }

  async source(id: string): Promise<Blob | null> {
    return this.reader.source(this.files[this.fileNumber(id)]);
  }

  private fileNumber(id: string): number {
    const file = /^\d+$/.test(id) ? Number(id) : -1;
    if (file < 0 || file >= this.files.length) throw this.reader.notFound(`No message has the id "${id}".`);
    return file;
  }

  private async parsed(file: number): Promise<ParsedMail> {
    if (this.last?.file === file) return this.last.mail;
    const mail = await this.reader.parse(this.files[file]);
    this.last = { file, mail };
    return mail;
  }
}
