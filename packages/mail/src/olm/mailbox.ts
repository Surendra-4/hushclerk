import { XmlSyntaxError, decodeXml } from '@odt/xml';
import { ZipError } from '@odt/zip';
import type { ZipArchive, ZipEntry } from '@odt/zip';
import { referencedContentIds } from '../mime/content-ids';
import type { AttachmentInfo, MailFolder, MailMessage, MailSummary, Mailbox } from '../model';
import { AttachmentLocator } from './attachment-locator';
import { OlmError } from './error';
import { folderOfMessage } from './layout';
import type { OlmLayout } from './layout';
import { LruMap } from './lru-map';
import { readHeader, readMessage } from './message-xml';
import type { OlmAttachment } from './message-xml';

/** Summaries kept for folders being scrolled. Bounded, so listing a whole mailbox stays flat in memory. */
const CACHED_SUMMARIES = 16384;

/** Messages whose attachment lists are kept, so that fetching several attachments parses the message once. */
const CACHED_ATTACHMENT_LISTS = 32;

/**
 * The item an id names. The ids of folders, messages and attachments are all positions, written
 * as decimal numbers: in the folder list, among the archive's entries, among a message's attachments.
 */
function byId<T>(items: readonly T[], id: string): T | undefined {
  return /^\d+$/.test(id) ? items.at(Number(id)) : undefined;
}

/**
 * The text of a message file. Mail can hold bytes that are not valid text, half a character
 * where something was cut off, and one replacement character is better than a message that
 * cannot be read. So a file the strict decoder turns down is read as UTF-8, leniently.
 */
function textOf(bytes: Uint8Array): string {
  try {
    return decodeXml(bytes).text;
  } catch (error) {
    if (!(error instanceof XmlSyntaxError)) throw error;
    return new TextDecoder().decode(bytes);
  }
}

/**
 * A copy that shares nothing with `value`. A string cut out of a larger one keeps the whole of it
 * alive, so what is cached must not be made of pieces of a message file, or the cache would hold
 * every file it has seen.
 */
function detached<T>(value: T): T {
  return structuredClone(value);
}

/** A mailbox over an opened archive. Message files are read and parsed only when asked for. */
export class OlmMailbox implements Mailbox {
  readonly format = 'olm';
  readonly folders: readonly MailFolder[];
  readonly messageCount: number;

  private readonly archive: ZipArchive;
  private readonly layout: OlmLayout;
  private readonly locator: AttachmentLocator;
  private readonly summaries = new LruMap<number, Promise<MailSummary>>(CACHED_SUMMARIES);
  private readonly attachmentLists = new LruMap<string, readonly OlmAttachment[]>(CACHED_ATTACHMENT_LISTS);

  constructor(archive: ZipArchive, layout: OlmLayout) {
    this.archive = archive;
    this.layout = layout;
    this.folders = layout.folders;
    // An archive files each message in exactly one folder.
    this.messageCount = layout.folders.reduce((total, folder) => total + folder.messageCount, 0);
    this.locator = new AttachmentLocator(archive);
  }

  async list(folderId: string, offset: number, limit: number): Promise<MailSummary[]> {
    const messages = byId(this.layout.messages, folderId);
    if (messages === undefined) throw new OlmError('not-found', `No folder has the id ${folderId}`);
    const start = Math.max(0, offset);
    const summaries: MailSummary[] = [];
    // One after another, in archive order: the zip reader fetches a stretch of the archive at a
    // time and serves the entries that follow from it, which reads started side by side would
    // each do for themselves. It also keeps a single message in memory at once.
    for (const index of messages.slice(start, start + Math.max(0, limit))) {
      summaries.push(await this.summary(index, folderId));
    }
    return summaries;
  }

  async message(id: string): Promise<MailMessage> {
    const { entry, folderId } = this.messageFile(id);
    const message = await this.parse(entry, readMessage);
    this.attachmentLists.set(id, detached(message.attachments));
    const shown = message.html === null ? new Set<string>() : referencedContentIds(message.html);
    return {
      id,
      folderId,
      subject: message.subject,
      from: message.from,
      to: message.to,
      date: message.date,
      attachmentCount: message.attachments.length,
      cc: message.cc,
      bcc: message.bcc,
      replyTo: message.replyTo,
      messageId: message.messageId,
      inReplyTo: message.inReplyTo,
      references: message.references,
      text: message.text,
      html: message.html,
      attachments: message.attachments.map(({ fileName, contentType, contentId, url }, index): AttachmentInfo => ({
        id: String(index),
        fileName,
        contentType,
        // The size the message states is that of the attachment encoded for transfer, about a
        // third more than the file. The archive entry has the real one.
        size: this.locator.find(url, entry.name)?.size ?? null,
        // Mail programs give Content-IDs to ordinary attachments too. Only one the HTML
        // refers to is shown inside it.
        inline: contentId !== null && shown.has(contentId),
        contentId,
      })),
    };
  }

  async attachment(messageId: string, attachmentId: string): Promise<Blob> {
    const { entry } = this.messageFile(messageId);
    let attachments = this.attachmentLists.get(messageId);
    if (attachments === undefined) {
      attachments = detached((await this.parse(entry, readHeader)).attachments);
      this.attachmentLists.set(messageId, attachments);
    }
    const attachment = byId(attachments, attachmentId);
    if (attachment === undefined) {
      throw new OlmError('not-found', `The message has no attachment with the id ${attachmentId}`);
    }
    const data = this.locator.find(attachment.url, entry.name);
    if (data === undefined) {
      throw new OlmError('damaged', `The archive does not hold the data of ${attachment.fileName}`);
    }
    try {
      return await this.archive.blob(data.name, attachment.contentType);
    } catch (error) {
      if (!(error instanceof ZipError)) throw error;
      throw new OlmError('damaged', `${attachment.fileName} cannot be read: ${error.message}`, { cause: error });
    }
  }

  /** Always null: an archive holds the fields Outlook parsed out of a message, not its source. */
  source(): Promise<null> {
    return Promise.resolve(null);
  }

  /** The message file `id` names and the id of its folder; rejects an id that names no message. */
  private messageFile(id: string): { entry: ZipEntry; folderId: string } {
    const entry = byId(this.archive.entries, id);
    const folder = entry === undefined ? null : folderOfMessage(entry.name);
    const folderId = folder === null ? undefined : this.layout.folderIds.get(folder);
    if (entry === undefined || folderId === undefined) {
      throw new OlmError('not-found', `No message has the id ${id}`);
    }
    return { entry, folderId };
  }

  /**
   * Reads a message file and hands its text to `read`; a fault in the file itself is reported
   * as `damaged`.
   *
   * The entry is asked for by name. Outlook writes the `Accounts/` directory entry several times,
   * and in an archive with repeated names the zip reader looks an entry object up by scanning.
   */
  private async parse<T>(entry: ZipEntry, read: (xml: string) => T): Promise<T> {
    try {
      return read(textOf(await this.archive.read(entry.name)));
    } catch (error) {
      if (!(error instanceof ZipError || error instanceof XmlSyntaxError)) throw error;
      throw new OlmError('damaged', `The message cannot be read: ${error.message}`, { cause: error });
    }
  }

  /** The summary of the message at `index` among the archive's entries. */
  private summary(index: number, folderId: string): Promise<MailSummary> {
    const cached = this.summaries.get(index);
    if (cached !== undefined) return cached;
    const pending = this.readSummary(index, folderId);
    this.summaries.set(index, pending);
    // A read that failed for a reason outside the archive may work when asked for again.
    pending.catch(() => this.summaries.delete(index));
    return pending;
  }

  private async readSummary(index: number, folderId: string): Promise<MailSummary> {
    const id = String(index);
    try {
      const { subject, from, to, date, attachments } = await this.parse(this.archive.entries[index], readHeader);
      return { id, folderId, ...detached({ subject, from, to, date }), attachmentCount: attachments.length };
    } catch (error) {
      if (!(error instanceof OlmError)) throw error;
      // One unreadable message must not take its folder's listing down with it. It is listed
      // blank, and opening it says what is wrong.
      return { id, folderId, subject: '', from: null, to: [], date: null, attachmentCount: 0 };
    }
  }
}
