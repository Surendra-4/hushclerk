/**
 * The mail model shared by every reader (OLM, MBOX, MSG, EML) and every exporter.
 * Readers produce it, exporters and the inbox view consume it, and nothing else crosses between them.
 */

export interface MailAddress {
  /** Display name; '' when the source has only an address. */
  name: string;
  address: string;
}

export interface AttachmentInfo {
  /** Unique within its message. */
  id: string;
  fileName: string;
  contentType: string;
  /** Size in bytes when the source records it. */
  size: number | null;
  /** True when the HTML body refers to this attachment by its Content-ID, so it is shown inside the message. */
  inline: boolean;
  /** The Content-ID without its angle brackets. */
  contentId: string | null;
}

export interface MailSummary {
  /** Unique within its mailbox. */
  id: string;
  folderId: string;
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  /** When the message was sent, falling back to when it was received. */
  date: Date | null;
  /** Every attachment, inline ones included. */
  attachmentCount: number;
}

export interface MailMessage extends MailSummary {
  cc: MailAddress[];
  bcc: MailAddress[];
  replyTo: MailAddress[];
  /** With its angle brackets, as are `inReplyTo` and `references`. */
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  /** Plain-text body when the source has one. */
  text: string | null;
  /** HTML body exactly as stored. Untrusted: sanitize before showing it. */
  html: string | null;
  attachments: AttachmentInfo[];
}

export interface MailFolder {
  id: string;
  name: string;
  parentId: string | null;
  messageCount: number;
}

/** An opened mail file. Flat formats expose one folder. */
export interface Mailbox {
  readonly format: 'olm' | 'mbox' | 'msg' | 'eml';
  /** Parents before children. */
  readonly folders: readonly MailFolder[];
  /**
   * How many messages the file holds. A message filed under several folders, as a Gmail message
   * is under each of its labels, counts once, so this can be less than the folders' counts added up.
   */
  readonly messageCount: number;
  /** Summaries of a folder's messages in stored order. Reads only what the range needs. */
  list(folderId: string, offset: number, limit: number): Promise<MailSummary[]>;
  message(id: string): Promise<MailMessage>;
  attachment(messageId: string, attachmentId: string): Promise<Blob>;
  /** The original RFC 822 source when the format keeps one (mbox, eml); null otherwise. */
  source(id: string): Promise<Blob | null>;
}

export interface OpenProgress {
  /** Messages or bytes handled so far, in the unit the reader counts in. */
  done: number;
  /** The same unit's total, when known up front. */
  total: number | null;
}
