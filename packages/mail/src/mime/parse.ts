import PostalMime from 'postal-mime';
import type { Address, Attachment, Email } from 'postal-mime';
import type { AttachmentInfo, MailAddress } from '../model';
import { cleanContentId, referencedContentIds } from './content-ids';
import { parseMailDate } from './date';
import { messageFileName, unnamedAttachment } from './media-types';
import type { ParsedMail } from './parsed-mail';

const LF = 0x0a;
const CR = 0x0d;

const encoder = new TextEncoder();

/**
 * Parses one RFC 822 message, or just its header block when that is all the caller has read.
 * An attached message stays an attachment instead of being merged into the body.
 * Rejects when the message is built to exhaust a parser (parts nested or repeated without end).
 */
export async function parseMime(source: ArrayBuffer | Uint8Array | string): Promise<ParsedMail> {
  const email = await PostalMime.parse(source, { forceRfc822Attachments: true });
  const html = email.html ?? null;
  const referenced = html === null ? new Set<string>() : referencedContentIds(html);

  const contents: Uint8Array<ArrayBuffer>[] = [];
  const attachments: AttachmentInfo[] = [];
  for (const part of email.attachments) {
    const content = bytesOf(part.content);
    const contentId = part.contentId === undefined ? null : cleanContentId(part.contentId);
    contents.push(content);
    attachments.push({
      id: String(attachments.length),
      fileName: part.filename?.trim() || (await nameFor(part, content, attachments.length + 1)),
      contentType: part.mimeType || 'application/octet-stream',
      size: content.byteLength,
      inline: contentId !== null && referenced.has(contentId),
      contentId,
    });
  }

  return {
    subject: (email.subject ?? '').replace(/\s+/g, ' ').trim(),
    from: mailboxes(email.from === undefined ? [] : [email.from])[0] ?? null,
    to: mailboxes(email.to),
    cc: mailboxes(email.cc),
    bcc: mailboxes(email.bcc),
    replyTo: mailboxes(email.replyTo),
    date: dateOf(email),
    messageId: messageIds(email.messageId)[0] ?? null,
    inReplyTo: messageIds(email.inReplyTo)[0] ?? null,
    references: messageIds(email.references),
    text: email.text ?? null,
    html,
    attachments,
    content: (index) => contents[index],
  };
}

/**
 * The message ids in a Message-ID, In-Reply-To or References value, each in its `<id>` form.
 * Ids written without their angle brackets are given them, so that a reply still finds its parent.
 */
export function messageIds(value: string | null | undefined): string[] {
  if (value === null || value === undefined) return [];
  const bracketed = value.match(/<[^<>\s]+>/g);
  if (bracketed !== null) return bracketed;
  return value
    .split(/[\s,]+/)
    .filter((token) => token.includes('@'))
    .map((token) => `<${token}>`);
}

/** The header block at the start of a message: everything before its first empty line. */
function headerBlockOf(message: Uint8Array): Uint8Array {
  if (message[0] === LF || (message[0] === CR && message[1] === LF)) return message.subarray(0, 0);
  for (let at = message.indexOf(LF); at >= 0; at = message.indexOf(LF, at + 1)) {
    const next = message[at + 1];
    if (next === LF || (next === CR && message[at + 2] === LF)) return message.subarray(0, at + 1);
  }
  return message;
}

/** Groups ("Team: a@x, b@x;") are flattened to their members. */
function mailboxes(addresses: Address[] | undefined): MailAddress[] {
  const result: MailAddress[] = [];
  for (const entry of addresses ?? []) {
    if (entry.group === undefined) result.push({ name: entry.name, address: entry.address });
    else for (const member of entry.group) result.push({ name: member.name, address: member.address });
  }
  return result;
}

/** When the message was sent; failing that, when the last server to handle it received it. */
function dateOf(email: Email): Date | null {
  const header = (key: string) => email.headers.find((entry) => entry.key === key)?.value;
  const sent = parseMailDate(header('date') ?? '');
  if (sent !== null) return sent;
  // The newest Received header is the first one, and its date follows the last semicolon.
  const received = header('received') ?? '';
  const semicolon = received.lastIndexOf(';');
  return semicolon < 0 ? null : parseMailDate(received.slice(semicolon + 1));
}

/** A name for a part that names no file. An attached message is called after its subject, as mail programs call it. */
async function nameFor(part: Attachment, content: Uint8Array, position: number): Promise<string> {
  if (part.mimeType !== 'message/rfc822') return unnamedAttachment(part.mimeType, position);
  const subject = await PostalMime.parse(headerBlockOf(content)).then(
    (attached) => attached.subject ?? '',
    // Headers no parser will take must not cost the message around them its attachment.
    () => '',
  );
  return messageFileName(subject, '.eml');
}

function bytesOf(content: Attachment['content']): Uint8Array<ArrayBuffer> {
  return typeof content === 'string' ? encoder.encode(content) : new Uint8Array(content);
}
