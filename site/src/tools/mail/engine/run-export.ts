import { exportMailbox } from '@odt/mail/export';
import type { ExportRequest, ExportSelection, PdfSetup } from '@odt/mail/export';
import type { Mailbox } from '@odt/mail/model';
import { MailToolError } from '../errors';
import type { ExportOrder } from '../export-plan';

/** Rows asked for at a time when the first messages of a folder have to be named one by one. */
const PAGE = 200;

export interface ExportOutcome {
  /** The ZIP: the exported files, and a report that lists anything left out. */
  file: Blob;
  /** Messages exported. */
  exported: number;
  /** Messages that could not be exported. The report in the ZIP names each with the reason. */
  failed: number;
}

export interface ExportHooks {
  /** Called as messages are handled: `done` of `total`, `failed` of them not exported. */
  onProgress: (done: number, total: number, failed: number) => void;
  /** Aborting it ends the export, which then rejects with MailToolError 'stopped'. */
  signal: AbortSignal;
  /** Awaited before each message and each page of a listing, so that the caller can let other work in. */
  checkpoint: () => Promise<void>;
  /** The fonts for PDFs. Asked for only when the order is for PDFs. */
  pdf: () => Promise<PdfSetup>;
}

function stopped(): MailToolError {
  return new MailToolError('stopped', 'The export was cancelled');
}

/** The ids of the first `limit` messages of `folderIds`, folder after folder, each id once. */
async function firstIds(mailbox: Mailbox, folderIds: readonly string[], limit: number, hooks: ExportHooks): Promise<string[]> {
  const ids = new Set<string>();
  const pageSize = Math.min(PAGE, limit);
  for (const folderId of folderIds) {
    for (let offset = 0; ids.size < limit; offset += pageSize) {
      await hooks.checkpoint();
      if (hooks.signal.aborted) throw stopped();
      const page = await mailbox.list(folderId, offset, pageSize);
      for (const row of page) {
        if (ids.size < limit) ids.add(row.id);
      }
      if (page.length < pageSize) break;
    }
  }
  return [...ids];
}

/** The messages an order covers, as the exporter is told about them. A limit is turned into the messages themselves. */
async function selectionOf(mailbox: Mailbox, order: ExportOrder, hooks: ExportHooks): Promise<ExportSelection> {
  const { scope, limit } = order;
  if (scope.kind === 'messages') {
    const ids = [...new Set(scope.ids)];
    return { kind: 'messages', messageIds: limit === null ? ids : ids.slice(0, limit) };
  }
  const folderIds = scope.kind === 'folder' ? [scope.folderId] : mailbox.folders.map((folder) => folder.id);
  if (limit !== null) return { kind: 'messages', messageIds: await firstIds(mailbox, folderIds, limit, hooks) };
  return scope.kind === 'folder' ? { kind: 'folders', folderIds } : { kind: 'all' };
}

/** `mailbox` as the exporter sees it during one export: the caller's other work gets in before every read. */
function paced(mailbox: Mailbox, checkpoint: () => Promise<void>): Mailbox {
  return {
    format: mailbox.format,
    folders: mailbox.folders,
    messageCount: mailbox.messageCount,
    async list(folderId, offset, limit) {
      await checkpoint();
      return mailbox.list(folderId, offset, limit);
    },
    async message(id) {
      await checkpoint();
      return mailbox.message(id);
    },
    attachment: (messageId, attachmentId) => mailbox.attachment(messageId, attachmentId),
    source: (id) => mailbox.source(id),
  };
}

/** What the exporter is asked for. The spreadsheet or the attachments on their own are exports without message files. */
async function requestFor(order: ExportOrder, selection: ExportSelection, hooks: ExportHooks): Promise<ExportRequest> {
  const { format } = order;
  const files = format === 'index' || format === 'attachments' ? 'none' : format;
  return {
    selection,
    messages: files,
    attachments: format === 'attachments' || order.attachments ? 'beside' : 'none',
    index: format === 'index' || order.index ? 'xlsx' : 'none',
    timeZone: order.timeZone,
    pdf: format === 'pdf' ? await hooks.pdf() : undefined,
  };
}

/**
 * Carries out one export order on an open mailbox and resolves with the ZIP to hand to the
 * visitor. Rejects with MailToolError 'stopped' when `hooks.signal` is aborted, and as the
 * exporter does when the order cannot be carried out.
 */
export async function runExport(mailbox: Mailbox, order: ExportOrder, hooks: ExportHooks): Promise<ExportOutcome> {
  const selection = await selectionOf(mailbox, order, hooks);
  const request = await requestFor(order, selection, hooks);
  let last = { done: 0, failed: 0 };
  try {
    const file = await exportMailbox(
      paced(mailbox, hooks.checkpoint),
      request,
      (progress) => {
        last = progress;
        hooks.onProgress(progress.done, progress.total, progress.failed);
      },
      hooks.signal,
    );
    return { file, exported: last.done - last.failed, failed: last.failed };
  } catch (error) {
    if (hooks.signal.aborted) throw stopped();
    throw error;
  }
}
