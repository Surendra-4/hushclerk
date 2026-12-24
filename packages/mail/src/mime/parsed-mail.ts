import type { AttachmentInfo, MailAddress, MailMessage } from '../model';

/** A message as a reader decoded it, before it has a place (an id and a folder) in a mailbox. */
export interface ParsedMail {
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  replyTo: MailAddress[];
  date: Date | null;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  text: string | null;
  html: string | null;
  attachments: AttachmentInfo[];
  /** The bytes of the attachment at an index of `attachments`. */
  content(index: number): BlobPart;
}

/** What a list row shows of a message. */
export interface ParsedSummary {
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  date: Date | null;
  attachmentCount: number;
}

/** Gives a parsed message its place in a mailbox. */
export function toMailMessage(mail: ParsedMail, id: string, folderId: string): MailMessage {
  return {
    id,
    folderId,
    subject: mail.subject,
    from: mail.from,
    to: mail.to,
    date: mail.date,
    attachmentCount: mail.attachments.length,
    cc: mail.cc,
    bcc: mail.bcc,
    replyTo: mail.replyTo,
    messageId: mail.messageId,
    inReplyTo: mail.inReplyTo,
    references: mail.references,
    text: mail.text,
    html: mail.html,
    attachments: mail.attachments,
  };
}
