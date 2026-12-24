import { expose } from '@odt/app-kit';
import { messageToPdf } from '@odt/mail/export';
import type { PdfSetup } from '@odt/mail/export';
import type { MailFolder, MailMessage, MailSummary, Mailbox } from '@odt/mail/model';
import { loadPdfFonts } from '../../ui/pdf-fonts';
import { FolderIndex } from './engine/folder-index';
import { openFiles } from './engine/open-files';
import type { MailKind, OpenStep, SkippedFile, SourceFile } from './engine/open-files';
import { runExport } from './engine/run-export';
import type { ExportOutcome } from './engine/run-export';
import { MailToolError } from './errors';
import type { ExportOrder } from './export-plan';

/** What the page learns about the files it handed over. */
export interface OpenResult {
  /** The mailbox that is now open. Null when none of the files could be opened. */
  opened: OpenedMail | null;
  /** The files that were left out, each with the reader's code for why. */
  skipped: SkippedFile[];
}

export interface OpenedMail {
  format: Mailbox['format'];
  /** Parents before children. */
  folders: MailFolder[];
  /** How many messages there are, each counted once. */
  messageCount: number;
}

/** The least time between two progress reports to the page, in milliseconds. Each one is a message. */
const REPORT_EVERY_MS = 100;

/** The one mailbox this worker holds, for as long as the page shows it. Files are read from it in slices. */
let mailbox: Mailbox | null = null;
let index: FolderIndex | null = null;
/** Counts openings and closings, so that an opening still under way can tell it has been overtaken. */
let openTurn = 0;
let exporting: AbortController | null = null;
/** The search asked for last, kept because its rows are asked for next. */
let found: { folderId: string; query: string; positions: Uint32Array } | null = null;

const channel = new MessageChannel();
const waiting: (() => void)[] = [];
channel.port1.onmessage = (): void => waiting.shift()?.();

/**
 * Resolves once the worker has dealt with the messages already waiting for it: rows the list on
 * screen asks for, or a cancel. A message to itself gets in line behind them, and unlike a timer
 * is not slowed down when it is used over and over.
 */
function afterWaitingMessages(): Promise<void> {
  return new Promise((resolve) => {
    waiting.push(resolve);
    channel.port2.postMessage(null);
  });
}

/** `report`, called at most every REPORT_EVERY_MS, and always for the last step of `total`. */
function paced<Rest extends unknown[]>(
  report: (done: number, total: number, ...rest: Rest) => void,
): (done: number, total: number, ...rest: Rest) => void {
  let last = -Infinity;
  return (done, total, ...rest) => {
    const now = performance.now();
    if (done < total && now - last < REPORT_EVERY_MS) return;
    last = now;
    report(done, total, ...rest);
  };
}

function current(): Mailbox {
  if (mailbox === null) throw new MailToolError('no-mailbox', 'No mailbox is open');
  return mailbox;
}

function folder(id: string): MailFolder {
  const match = current().folders.find((candidate) => candidate.id === id);
  if (match === undefined) throw new MailToolError('not-found', `No folder has the id "${id}"`);
  return match;
}

function release(): void {
  openTurn++;
  exporting?.abort();
  index?.stop();
  mailbox = null;
  index = null;
  found = null;
}

async function positions(folderId: string, query: string, onProgress?: (done: number, total: number) => void): Promise<Uint32Array> {
  if (found?.folderId === folderId && found.query === query) return found.positions;
  if (index === null) throw new MailToolError('no-mailbox', 'No mailbox is open');
  const matches = await index.matches(folder(folderId), query, { onProgress, checkpoint: afterWaitingMessages });
  found = { folderId, query, positions: matches };
  return matches;
}

const EMPTY_MESSAGE: MailMessage = {
  id: '0',
  folderId: 'none',
  subject: '',
  from: null,
  to: [],
  date: null,
  attachmentCount: 0,
  cc: [],
  bcc: [],
  replyTo: [],
  messageId: null,
  inReplyTo: null,
  references: [],
  text: null,
  html: null,
  attachments: [],
};

/** A mailbox of one empty message, to draw a first PDF from before any mail is open. */
const EMPTY_MAILBOX: Mailbox = {
  format: 'eml',
  folders: [],
  messageCount: 1,
  list: () => Promise.resolve([]),
  message: () => Promise.resolve(EMPTY_MESSAGE),
  attachment: () => Promise.resolve(new Blob()),
  source: () => Promise.resolve(null),
};

let pdfSetup: Promise<PdfSetup> | null = null;

/**
 * The fonts for PDFs, with the PDF writer loaded and the fonts parsed. The writer's code is a
 * separate file that is fetched on first use; drawing one empty page fetches it now, so that an
 * export works after the visitor has gone offline. A failure is not kept: the next call tries again.
 */
function pdfReady(): Promise<PdfSetup> {
  if (pdfSetup === null) {
    const attempt = loadPdfFonts().then(async ({ regular, bold }) => {
      const setup: PdfSetup = { fonts: regular, boldFont: bold };
      await messageToPdf(EMPTY_MAILBOX, EMPTY_MESSAGE.id, setup);
      return setup;
    });
    pdfSetup = attempt;
    attempt.catch(() => {
      if (pdfSetup === attempt) pdfSetup = null;
    });
  }
  return pdfSetup;
}

const api = {
  /**
   * Opens `files` in place of whatever was open. A file its reader turns down is listed in
   * `skipped` and the others still open. An opening that is overtaken by another call to `open`
   * or `close` rejects with MailToolError 'stopped'.
   */
  async open(kind: MailKind, files: SourceFile[], onStep: (step: OpenStep) => void): Promise<OpenResult> {
    release();
    const turn = openTurn;
    const report = paced((_done: number, _total: number, step: OpenStep) => onStep(step));
    const { mailbox: opened, skipped } = await openFiles(
      kind,
      files,
      (step) => report(step.done, step.total ?? Infinity, step),
      () => turn === openTurn,
    );
    if (turn !== openTurn) throw new MailToolError('stopped', 'Another file was opened meanwhile');
    mailbox = opened;
    index = opened === null ? null : new FolderIndex(opened);
    if (opened === null) return { opened: null, skipped };
    return { opened: { format: opened.format, folders: [...opened.folders], messageCount: opened.messageCount }, skipped };
  },

  /** Lets go of the mailbox, and stops an opening, a search or an export that is under way. */
  close(): void {
    release();
  },

  /** Rows `offset` to `offset + limit` of a folder, in stored order. */
  list(folderId: string, offset: number, limit: number): Promise<MailSummary[]> {
    return current().list(folderId, offset, limit);
  },

  /**
   * How many messages of a folder have `query` in their sender or subject. The first search of a
   * folder reads every row of it and reports how far it has got; `stopSearch` ends that, and the
   * search then rejects with MailToolError 'stopped'.
   */
  async search(folderId: string, query: string, onProgress: (done: number, total: number) => void): Promise<number> {
    return (await positions(folderId, query, paced(onProgress))).length;
  },

  /** Rows `offset` to `offset + limit` of what `search` found for the same folder and query. */
  async matches(folderId: string, query: string, offset: number, limit: number): Promise<MailSummary[]> {
    const wanted = (await positions(folderId, query)).subarray(offset, offset + limit);
    const rows: MailSummary[] = [];
    // Neighbours in the folder are asked for together: the readers read a stretch faster than its rows one by one.
    for (let from = 0; from < wanted.length; ) {
      let to = from + 1;
      while (to < wanted.length && wanted[to] === wanted[to - 1] + 1) to++;
      rows.push(...(await current().list(folderId, wanted[from], to - from)));
      from = to;
    }
    return rows;
  },

  /**
   * The ids of the messages of a folder that `search` finds for `query`: all of the folder's for
   * a blank one. Reads the folder as `search` does, with the same progress and the same stop.
   */
  async ids(folderId: string, query: string, onProgress: (done: number, total: number) => void): Promise<string[]> {
    if (index === null) throw new MailToolError('no-mailbox', 'No mailbox is open');
    return index.ids(folder(folderId), query, { onProgress: paced(onProgress), checkpoint: afterWaitingMessages });
  },

  /** Stops the reading of a folder that a search or `ids` set off. */
  stopSearch(): void {
    index?.stop();
  },

  message(id: string): Promise<MailMessage> {
    return current().message(id);
  },

  attachment(messageId: string, attachmentId: string): Promise<Blob> {
    return current().attachment(messageId, attachmentId);
  },

  /**
   * Fetches what a PDF export needs beyond this worker's own code: the fonts and the PDF writer.
   * Called in the background once the page has loaded. Rejects with PdfFontsError.
   */
  async prepare(): Promise<void> {
    await pdfReady();
  },

  /**
   * Carries out an export and resolves with the ZIP. Between messages the worker answers its
   * other calls, so the list on screen stays live and `cancelExport` is heard: the export then
   * rejects with MailToolError 'stopped'.
   */
  async exportMail(order: ExportOrder, onProgress: (done: number, total: number, failed: number) => void): Promise<ExportOutcome> {
    exporting?.abort();
    const controller = new AbortController();
    exporting = controller;
    try {
      return await runExport(current(), order, {
        onProgress: paced(onProgress),
        signal: controller.signal,
        checkpoint: afterWaitingMessages,
        pdf: pdfReady,
      });
    } finally {
      if (exporting === controller) exporting = null;
    }
  },

  /** Stops the export under way, if there is one. */
  cancelExport(): void {
    exporting?.abort();
  },
};

export type MailWorkerApi = typeof api;

expose(api);
