import type { CellValue } from '@odt/sheets';
import { createZip, type ZipInput } from '@odt/zip';
import type { MailMessage, MailSummary, Mailbox } from '../model';
import { Channel } from './channel';
import { emlOf, type AttachmentReader } from './eml';
import { MailExportError } from './errors';
import { NameRegistry, attachmentName, messageStem } from './file-names';
import { folderPlaces, zipPath, type FolderPlace } from './folders';
import { indexColumns, indexRow, writeIndex } from './index-sheet';
import { MboxWriter } from './mbox';
import { messageIds } from './mime/headers';
import { loadPdfRenderer, type PdfSetup } from './pdf';
import type { MessagePdfRenderer } from './pdf/message-pdf';
import { reasonOf, reportText, type Failure, type FolderCount } from './report';
import { WallClock, isValidDate, shortDate, type WallTime } from './wall-clock';

/** Which messages to export: everything, whole folders, or individual messages. */
export type ExportSelection =
  | { kind: 'all' }
  /** Exactly these folders; a subfolder is included only when it is listed too. */
  | { kind: 'folders'; folderIds: string[] }
  | { kind: 'messages'; messageIds: string[] };

export interface ExportRequest {
  selection: ExportSelection;
  /**
   * 'eml': one .eml file per message. 'mbox': one .mbox file per folder. 'pdf': one PDF per
   * message. 'none': no message files, for an export of only the attachments or only the index.
   */
  messages: 'eml' | 'mbox' | 'pdf' | 'none';
  /**
   * Whether attachments are also saved as files of their own, named after their message:
   * 'beside' puts them in the message's folder, 'separate' under "Attachments/" in the same
   * folder layout. EML and mbox files carry their attachments inside either way.
   */
  attachments: 'none' | 'beside' | 'separate';
  /** A spreadsheet that lists every exported message and the file it is in. */
  index: 'none' | 'xlsx' | 'csv';
  /** IANA time zone for the dates in file names, the index and PDFs, such as "Asia/Kolkata". Default "UTC". */
  timeZone?: string;
  /** Required when `messages` is 'pdf'. */
  pdf?: PdfSetup;
}

export interface ExportProgress {
  /** Messages handled so far, failed ones included. A message counts once however many folders list it. */
  done: number;
  /**
   * Messages to handle. For selected folders this is an upper bound until the last call, because
   * only reading the folders shows which messages they share.
   */
  total: number;
  /** Messages that could not be exported; each is listed in the report inside the ZIP. */
  failed: number;
}

const PAGE_SIZE = 200;
const REPORT_NAME = 'Export report.txt';
const INDEX_STEM = 'Index';
const ATTACHMENTS_DIRECTORY = 'Attachments';
const utf8 = new TextEncoder();

interface Candidate {
  id: string;
  /** The folder whose listing gave the message; null for a message that was selected by its id. */
  folderId: string | null;
  summary: MailSummary | null;
}

interface ExportContext {
  mailbox: Mailbox;
  request: ExportRequest;
  clock: WallClock;
  /** Present when the messages are exported as PDFs. */
  pdf: MessagePdfRenderer | null;
  onProgress: ((progress: ExportProgress) => void) | undefined;
  signal: AbortSignal | undefined;
}

class MailboxExport {
  private readonly mailbox: Mailbox;
  private readonly request: ExportRequest;
  private readonly clock: WallClock;
  private readonly pdf: MessagePdfRenderer | null;
  private readonly onProgress: ((progress: ExportProgress) => void) | undefined;
  private readonly signal: AbortSignal | undefined;
  private readonly names = new NameRegistry();
  private readonly places: Map<string, FolderPlace>;
  private readonly counts = new Map<string, FolderCount>();
  private readonly mboxes = new Map<string, { writer: MboxWriter; path: string }>();
  private readonly failures: Failure[] = [];
  private readonly index: { name: string; rows: Channel<CellValue[]>; written: Promise<Blob> } | null;
  private orphans: FolderPlace | null = null;
  private done = 0;
  private failed = 0;
  private attachmentsSaved = 0;
  private total: number;

  constructor(context: ExportContext) {
    this.mailbox = context.mailbox;
    this.request = context.request;
    this.clock = context.clock;
    this.pdf = context.pdf;
    this.onProgress = context.onProgress;
    this.signal = context.signal;

    const { selection, index, messages } = this.request;
    // The export's own files are named first, so that a mail folder of the same name gives way.
    this.names.claim('', REPORT_NAME, '');
    this.names.claim('', ATTACHMENTS_DIRECTORY, '');
    if (index !== 'none') this.names.claim('', INDEX_STEM, `.${index}`);
    this.places = folderPlaces(this.mailbox.folders, this.names);

    if (selection.kind === 'messages') {
      this.total = new Set(selection.messageIds).size;
    } else {
      const chosen = this.chosenFolders();
      const listed = chosen.reduce((sum, folder) => sum + folder.messageCount, 0);
      // Folders can share messages (a Gmail message is under each of its labels), so their counts
      // added up may exceed what there is to export; the mailbox knows its number of messages.
      this.total = selection.kind === 'all' ? this.mailbox.messageCount : Math.min(listed, this.mailbox.messageCount);
      for (const folder of chosen) this.countOf(this.placeOf(folder.id));
    }

    if (index === 'none') {
      this.index = null;
    } else {
      const rows = new Channel<CellValue[]>();
      const written = writeIndex(index, indexColumns(this.clock.timeZone, messages !== 'none'), rows);
      // Should the writer stop early, the channel must not keep the export waiting for it.
      const release = (): void => rows.close();
      written.then(release, release);
      this.index = { name: `${INDEX_STEM}.${index}`, rows, written };
    }
  }

  /** Lets the index writer finish when the export ends early. */
  dispose(): void {
    this.index?.rows.close();
  }

  async *entries(): AsyncGenerator<ZipInput> {
    const created = new Date();
    for await (const candidate of this.candidates()) {
      this.checkAborted();
      try {
        yield* await this.exportMessage(candidate);
      } catch (error) {
        this.checkAborted();
        this.recordFailedMessage(candidate, error);
      }
      this.done++;
      this.total = Math.max(this.total, this.done);
      this.onProgress?.({ done: this.done, total: this.total, failed: this.failed });
    }
    this.checkAborted();

    for (const { writer, path } of this.mboxes.values()) yield { name: path, data: writer.finish() };
    if (this.index !== null) {
      this.index.rows.close();
      yield { name: this.index.name, data: await this.index.written };
    }
    const report = reportText({
      created,
      source: this.mailbox.format,
      messages: this.request.messages,
      attachments: this.request.attachments,
      attachmentsSaved: this.attachmentsSaved,
      indexName: this.index?.name ?? null,
      timeZone: this.clock.timeZone,
      folders: [...this.counts.values()],
      failures: this.failures,
    });
    yield { name: REPORT_NAME, data: utf8.encode(report), compress: true };
    if (this.total !== this.done) this.onProgress?.({ done: this.done, total: this.done, failed: this.failed });
  }

  private checkAborted(): void {
    if (this.signal?.aborted) throw new MailExportError('aborted', 'The export was cancelled');
  }

  private chosenFolders(): Mailbox['folders'] {
    const { selection } = this.request;
    if (selection.kind !== 'folders') return this.mailbox.folders;
    const wanted = new Set(selection.folderIds);
    for (const id of wanted) {
      if (!this.places.has(id)) throw new MailExportError('bad-request', `The mailbox has no folder "${id}"`);
    }
    return this.mailbox.folders.filter((folder) => wanted.has(folder.id));
  }

  /**
   * The messages to export, each once. A message that several of the chosen folders list belongs
   * to the first of them.
   */
  private async *candidates(): AsyncGenerator<Candidate> {
    const { selection } = this.request;
    if (selection.kind === 'messages') {
      for (const id of new Set(selection.messageIds)) yield { id, folderId: null, summary: null };
      return;
    }
    const seen = new Set<string>();
    for (const folder of this.chosenFolders()) {
      for (let offset = 0; ; offset += PAGE_SIZE) {
        let page: MailSummary[];
        try {
          page = await this.mailbox.list(folder.id, offset, PAGE_SIZE);
        } catch (error) {
          this.checkAborted();
          this.failures.push({
            item: 'Folder',
            folder: this.placeOf(folder.id).label,
            subject: '',
            date: '',
            messageId: '',
            reason: `Its messages from number ${offset + 1} on could not be listed: ${reasonOf(error)}`,
          });
          break;
        }
        for (const summary of page) {
          if (seen.has(summary.id)) continue;
          seen.add(summary.id);
          yield { id: summary.id, folderId: folder.id, summary };
        }
        if (page.length < PAGE_SIZE) break;
      }
    }
  }

  private placeOf(folderId: string): FolderPlace {
    const place = this.places.get(folderId);
    if (place !== undefined) return place;
    this.orphans ??= { label: '(unknown folder)', path: this.names.claim('', 'Unknown folder', '') };
    return this.orphans;
  }

  private countOf(place: FolderPlace): FolderCount {
    let count = this.counts.get(place.path);
    if (count === undefined) {
      count = { label: place.label, exported: 0, failed: 0 };
      this.counts.set(place.path, count);
    }
    return count;
  }

  private mboxOf(place: FolderPlace): { writer: MboxWriter; path: string } {
    let box = this.mboxes.get(place.path);
    if (box === undefined) {
      const slash = place.path.lastIndexOf('/');
      const directory = slash < 0 ? '' : place.path.slice(0, slash);
      const stem = this.names.claim(directory, place.path.slice(slash + 1), '.mbox');
      box = { writer: new MboxWriter(), path: zipPath(directory, `${stem}.mbox`) };
      this.mboxes.set(place.path, box);
    }
    return box;
  }

  /** Exports one message and returns its files, which are only added to the ZIP once all of them exist. */
  private async exportMessage(candidate: Candidate): Promise<ZipInput[]> {
    const message = await this.mailbox.message(candidate.id);
    const place = this.placeOf(candidate.folderId ?? message.folderId);
    const time = isValidDate(message.date) ? this.clock.at(message.date) : null;
    const modified = isValidDate(message.date) ? message.date : undefined;
    const title = messageStem(time, message.subject);
    const entries: ZipInput[] = [];

    // An attachment is read once even when it goes both into the message and into a file of its own.
    const contents = new Map<string, Promise<Blob>>();
    const read: AttachmentReader = (attachment) => {
      let content = contents.get(attachment.id);
      if (content === undefined) {
        content = this.mailbox.attachment(message.id, attachment.id);
        contents.set(attachment.id, content);
      }
      return content;
    };

    const kind = this.request.messages;
    let stem = title;
    let file: string | undefined;
    if (kind === 'mbox') {
      const eml = await emlOf(this.mailbox, message, read);
      const box = this.mboxOf(place);
      await box.writer.add(eml, message.from, message.date);
      file = box.path;
    } else if (kind !== 'none') {
      const data = this.pdf === null ? await emlOf(this.mailbox, message, read) : this.pdf.render(message, time);
      stem = this.names.claim(place.path, title, `.${kind}`);
      file = zipPath(place.path, `${stem}.${kind}`);
      entries.push({ name: file, data, modified });
    }

    if (this.request.attachments !== 'none') {
      const directory = this.request.attachments === 'beside' ? place.path : zipPath(ATTACHMENTS_DIRECTORY, place.path);
      for (const attachment of message.attachments) {
        this.checkAborted();
        let data: Blob;
        try {
          data = await read(attachment);
        } catch (error) {
          this.checkAborted();
          const item = `Attachment ${attachment.fileName || '(unnamed)'}`;
          this.failures.push(this.failure(item, place, message, time, error));
          continue;
        }
        const name = attachmentName(attachment.fileName, attachment.contentType);
        const unique = this.names.claim(directory, `${stem} - ${name.stem}`, name.extension);
        entries.push({ name: zipPath(directory, unique + name.extension), data, modified });
        this.attachmentsSaved++;
      }
    }

    await this.index?.rows.push(indexRow(place.label, message, time, file));
    this.countOf(place).exported++;
    return entries;
  }

  private failure(
    item: string,
    place: FolderPlace,
    message: Pick<MailMessage, 'subject'> & { messageId?: string | null },
    time: WallTime | null,
    error: unknown,
  ): Failure {
    return {
      item,
      folder: place.label,
      subject: message.subject,
      date: time === null ? '' : shortDate(time),
      messageId: messageIds(message.messageId ?? '')[0] ?? '',
      reason: reasonOf(error),
    };
  }

  private recordFailedMessage({ id, folderId, summary }: Candidate, error: unknown): void {
    this.failed++;
    if (summary === null || folderId === null) {
      // All that is known of a message that was chosen by its id and could not be read is that id.
      const unknown = { item: 'Message', folder: '', subject: '', date: '' };
      this.failures.push({ ...unknown, messageId: `id ${id}`, reason: reasonOf(error) });
      return;
    }
    const place = this.placeOf(folderId);
    const time = isValidDate(summary.date) ? this.clock.at(summary.date) : null;
    this.countOf(place).failed++;
    this.failures.push(this.failure('Message', place, summary, time, error));
  }
}

/**
 * Exports a selection of a mailbox as one ZIP whose directories are the mail folders.
 *
 * Each message becomes an .eml file, or joins its folder's .mbox file, or becomes a PDF, as the
 * request says; attachments can be saved as files next to the messages or under "Attachments/";
 * an index spreadsheet lists every message with the file it went to. With `messages: 'none'`
 * the ZIP holds only the attachments, the index, or both. Files are named like
 * "2024-03-21 1405 - Subject.eml": legal on Windows and macOS, bounded in length and unique
 * within their folder, with the message's date as their modification time. Folder, subject and
 * attachment names from the mailbox are made safe first; none can place a file outside its folder.
 *
 * A message is exported once, however many of the chosen folders list it (a Gmail message is
 * under each of its labels): in the first of them. Messages are handled one at a time and their
 * data is referenced rather than copied, so memory does not grow with the mailbox. A message
 * that cannot be exported does not stop the run: it is listed with the reason in
 * "Export report.txt", which every export contains and which also states the number of messages
 * per folder. An attachment that cannot be read fails the .eml or .mbox entry it belongs to, but
 * only itself when the messages are PDFs or are not written at all.
 *
 * `onProgress` is called after each message. Aborting `signal` rejects with MailExportError
 * `aborted`; a request that cannot be carried out rejects with `bad-request`, `bad-font` or
 * `bad-time-zone` before anything is read.
 */
export async function exportMailbox(
  mailbox: Mailbox,
  request: ExportRequest,
  onProgress?: (progress: ExportProgress) => void,
  signal?: AbortSignal,
): Promise<Blob> {
  const clock = new WallClock(request.timeZone);
  if (request.messages === 'none' && request.attachments === 'none' && request.index === 'none') {
    throw new MailExportError('bad-request', 'The request asks for no messages, no attachments and no index');
  }
  let pdf: MessagePdfRenderer | null = null;
  if (request.messages === 'pdf') {
    if (request.pdf === undefined) throw new MailExportError('bad-request', 'Exporting PDFs needs fonts');
    pdf = await loadPdfRenderer(request.pdf);
  }
  const run = new MailboxExport({ mailbox, request, clock, pdf, onProgress, signal });
  try {
    return await createZip(run.entries());
  } catch (error) {
    if (signal?.aborted) throw new MailExportError('aborted', 'The export was cancelled', { cause: error });
    throw error;
  } finally {
    run.dispose();
  }
}
