import { expect } from 'vitest';
import { openEmlFiles } from '../../../src/eml';
import type { MailAddress, Mailbox } from '../../../src/model';
import { bytesOf, sha256 } from './files';

/** One attachment as scripts/mime-fixtures.py recorded it from Python's email parser. */
export interface OracleAttachment {
  /** Null when the part names no file. */
  fileName: string | null;
  contentType: string;
  /** Null for an attached message, which Python does not keep byte for byte. */
  size: number | null;
  sha256: string | null;
  contentId: string | null;
  inline: boolean;
  /** Subject of the attached message, for a message/rfc822 part. */
  attachedSubject: string | null;
}

/** One message as Python's email parser (policy=default) read it. */
export interface OracleMessage {
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  replyTo: MailAddress[];
  /** ISO 8601, UTC. */
  date: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  text: string | null;
  html: string | null;
  attachments: OracleAttachment[];
  /** Fields where Python's reading is not the expected one, with the reason. */
  unverified?: Record<string, string>;
}

/** Checks every field of a message, and the content of every attachment, against Python's reading. */
export async function expectToMatchPython(mailbox: Mailbox, id: string, expected: OracleMessage): Promise<void> {
  const message = await mailbox.message(id);
  const unverified = expected.unverified ?? {};
  const fields = {
    subject: message.subject,
    from: message.from,
    to: message.to,
    cc: message.cc,
    bcc: message.bcc,
    replyTo: message.replyTo,
    date: message.date?.toISOString() ?? null,
    messageId: message.messageId,
    inReplyTo: message.inReplyTo,
    references: message.references,
    text: message.text,
    html: message.html,
  };
  for (const [field, value] of Object.entries(fields)) {
    if (field in unverified) continue;
    expect(value, field).toEqual(expected[field as keyof typeof fields]);
  }

  expect(message.attachmentCount).toBe(expected.attachments.length);
  expect(message.attachments.map((attachment) => attachment.contentType)).toEqual(
    expected.attachments.map((attachment) => attachment.contentType),
  );
  for (const [index, attachment] of message.attachments.entries()) {
    const wanted = expected.attachments[index];
    if (wanted.fileName !== null) expect(attachment.fileName).toBe(wanted.fileName);
    expect(attachment.contentId).toBe(wanted.contentId);
    if (!('attachments.inline' in unverified)) expect(attachment.inline).toBe(wanted.inline);

    const content = await bytesOf(await mailbox.attachment(id, attachment.id));
    expect(attachment.size).toBe(content.length);
    if (wanted.sha256 !== null && !('attachments.content' in unverified)) {
      expect(content.length).toBe(wanted.size);
      expect(sha256(content)).toBe(wanted.sha256);
    }
    if (wanted.attachedSubject !== null) {
      const attached = await openEmlFiles([{ name: attachment.fileName, blob: new Blob([content]) }]);
      expect((await attached.message('0')).subject).toBe(wanted.attachedSubject);
    }
  }
}
