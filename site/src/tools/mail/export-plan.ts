import { FREE_EXPORT_LIMIT } from './limits';

/** Which messages an export takes: the ticked ones, the folder on screen, or everything. */
export type ExportScope = 'ticked' | 'folder' | 'mailbox';

/**
 * What an export writes: a mail file per message (EML), a mail file per folder (MBOX), a PDF per
 * message, nothing but the spreadsheet that lists the messages, or nothing but their attachments.
 */
export type ExportFormat = 'eml' | 'mbox' | 'pdf' | 'index' | 'attachments';

export interface ExportChoice {
  scope: ExportScope;
  format: ExportFormat;
  /** Save each attachment as a file beside its PDF. EML and MBOX files carry theirs inside. */
  attachments: boolean;
  /** Add a spreadsheet that lists every exported message. */
  index: boolean;
}

/** What there is to choose from. */
export interface ExportSource {
  /** How many messages are ticked. */
  ticked: number;
  /** How many messages the folder on screen holds. */
  folder: number;
  /** How many messages the mailbox holds, each counted once. */
  mailbox: number;
}

/** How many messages a scope covers. */
export function scopeCount(scope: ExportScope, source: ExportSource): number {
  return source[scope];
}

/**
 * The scope once the number of ticked messages has gone from `before` to `after`. Ticking is how
 * a visitor says which messages they want, so the first tick turns the export to the ticked
 * messages, and unticking the last turns it back to `resting`: what it takes with nothing ticked.
 * A scope picked by hand while messages are ticked is left alone.
 */
export function scopeAfterTicking(scope: ExportScope, ticked: { before: number; after: number }, resting: ExportScope): ExportScope {
  if (ticked.before === 0 && ticked.after > 0) return 'ticked';
  if (ticked.before > 0 && ticked.after === 0 && scope === 'ticked') return resting;
  return scope;
}

export interface Allowance {
  /** True when the export is larger than a visitor without a licence may take whole. */
  locked: boolean;
  /** How many of its messages go ahead without a licence. */
  free: number;
}

/** What becomes of an export of `count` messages for a visitor whose licence does or does not unlock the tool. */
export function freeAllowance(count: number, unlocked: boolean): Allowance {
  return { locked: !unlocked && count > FREE_EXPORT_LIMIT, free: Math.min(count, FREE_EXPORT_LIMIT) };
}

/** The messages of an order: all of them, one folder's, or the ones named. */
export type OrderScope = { kind: 'all' } | { kind: 'folder'; folderId: string } | { kind: 'messages'; ids: string[] };

/** An export as the worker is asked to carry it out. */
export interface ExportOrder {
  scope: OrderScope;
  format: ExportFormat;
  /** With PDFs: each attachment as a file beside its message. */
  attachments: boolean;
  /** With message files or attachments: a spreadsheet that lists every message. */
  index: boolean;
  /** IANA time zone for the dates in file names, PDFs and the spreadsheet. */
  timeZone: string;
  /** Stop after the first this many messages. Null takes them all. */
  limit: number | null;
}

/**
 * The order for a choice. `ticked` are the ids of the ticked messages in the order they were
 * ticked. A switch counts only where it means something: attachments beside PDFs, and the
 * spreadsheet beside anything but itself.
 */
export function exportOrder(
  choice: ExportChoice,
  target: { folderId: string | null; ticked: readonly string[] },
  options: { timeZone: string; limit: number | null },
): ExportOrder {
  const scopes: Record<ExportScope, OrderScope> = {
    ticked: { kind: 'messages', ids: [...target.ticked] },
    // Without a folder on screen there is nothing "this folder" could mean.
    folder: target.folderId === null ? { kind: 'messages', ids: [] } : { kind: 'folder', folderId: target.folderId },
    mailbox: { kind: 'all' },
  };
  return {
    scope: scopes[choice.scope],
    format: choice.format,
    attachments: choice.format === 'pdf' && choice.attachments,
    index: choice.format !== 'index' && choice.index,
    timeZone: options.timeZone,
    limit: options.limit,
  };
}
