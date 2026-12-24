import type { AttachmentInfo, MailMessage, Mailbox } from '../model';
import { base64Blob } from './mime/base64';
import {
  addressHeader,
  dateHeader,
  fileNameParameters,
  foldTokens,
  messageIdHeader,
  messageIds,
  parameter,
  parameterHeader,
  unstructuredHeader,
  type Parameter,
} from './mime/headers';
import { encodeText } from './mime/text-body';
import { isValidDate } from './wall-clock';

const CRLF = '\r\n';
const EML_TYPE = 'message/rfc822';
const TOKEN = "[a-z0-9!#$%&'*+\\-.^_`|~]+";
const MEDIA_TYPE = new RegExp(`^${TOKEN}/${TOKEN}$`);

/** Gives the content of one of the message's attachments. */
export type AttachmentReader = (attachment: AttachmentInfo) => Promise<Blob>;

/** A MIME entity: its own header lines, and its body as parts of the final Blob. */
interface Entity {
  headers: string[];
  body: BlobPart[];
}

/**
 * The body is written as UTF-8, so a <meta> tag that still declares the charset of the original
 * bytes is corrected: some mail programs believe it over the MIME header and show mojibake.
 */
function declaringUtf8(html: string): string {
  return html.replace(/(<meta\b[^>]*?\bcharset\s*=\s*["']?\s*)([\w.:+-]+)/gi, (tag, head: string, charset: string) =>
    /^utf-?8$/i.test(charset) ? tag : `${head}utf-8`,
  );
}

function mediaType(contentType: string): string {
  const type = contentType.split(';', 1)[0].trim().toLowerCase();
  // Message and multipart types may not be base64-encoded (RFC 2046 5.1.1, 5.2.1): a reader would
  // parse the base64 text itself as a message. Under a neutral type the file opens like any other.
  if (!MEDIA_TYPE.test(type) || /^(?:message|multipart)\//.test(type)) return 'application/octet-stream';
  return type;
}

function contentIdOf(attachment: AttachmentInfo): string | null {
  return attachment.contentId === null ? null : (messageIds(attachment.contentId)[0] ?? null);
}

function textEntity(subtype: 'plain' | 'html', text: string): Entity {
  const { transferEncoding, content } = encodeText(text);
  return {
    headers: [
      parameterHeader('Content-Type', `text/${subtype}`, [['charset=UTF-8']]),
      `Content-Transfer-Encoding: ${transferEncoding}${CRLF}`,
    ],
    body: [content],
  };
}

async function attachmentEntity(
  attachment: AttachmentInfo,
  disposition: 'attachment' | 'inline',
  read: AttachmentReader,
): Promise<Entity> {
  const names = fileNameParameters(attachment.fileName);
  const headers = [
    parameterHeader('Content-Type', mediaType(attachment.contentType), names.name),
    `Content-Transfer-Encoding: base64${CRLF}`,
    parameterHeader('Content-Disposition', disposition, names.filename),
  ];
  const contentId = contentIdOf(attachment);
  if (contentId !== null) headers.push(foldTokens('Content-ID', [contentId]));
  return { headers, body: [await base64Blob(await read(attachment))] };
}

/**
 * The CRLF in front of a boundary line belongs to the boundary (RFC 2046 5.1.1), so each part's
 * body is carried exactly, with or without a final line break of its own.
 */
function multipart(subtype: string, boundary: string, parts: readonly Entity[], parameters: Parameter[] = []): Entity {
  const body: BlobPart[] = [];
  for (const part of parts) body.push(`--${boundary}${CRLF}${part.headers.join('')}${CRLF}`, ...part.body, CRLF);
  body.push(`--${boundary}--${CRLF}`);
  const allParameters = [...parameters, parameter('boundary', boundary)];
  return { headers: [parameterHeader('Content-Type', `multipart/${subtype}`, allParameters)], body };
}

function messageHeaders(message: MailMessage): string[] {
  const headers: (string | null)[] = [
    isValidDate(message.date) ? dateHeader(message.date) : null,
    addressHeader('From', message.from === null ? [] : [message.from]),
    addressHeader('To', message.to),
    addressHeader('Cc', message.cc),
    addressHeader('Bcc', message.bcc),
    addressHeader('Reply-To', message.replyTo),
    unstructuredHeader('Subject', message.subject),
    messageIdHeader('Message-ID', messageIds(message.messageId ?? '').slice(0, 1)),
    messageIdHeader('In-Reply-To', [message.inReplyTo ?? '']),
    messageIdHeader('References', message.references),
    `MIME-Version: 1.0${CRLF}`,
  ];
  return headers.filter((header) => header !== null);
}

/**
 * Builds an RFC 5322 message from the model. A date, sender or message id the source does not
 * have is left out rather than invented. The text is written in UTF-8; attachments keep their
 * bytes. An inline image goes into multipart/related only when the HTML really refers to its
 * content id, because mail programs hide related parts that nothing points at.
 */
async function buildEml(message: MailMessage, read: AttachmentReader): Promise<Blob> {
  let boundaries = 0;
  // "=_" cannot occur in base64 or quoted-printable text, and text-body.ts keeps it out of 7bit
  // text, so a boundary never needs to be checked against the content it separates.
  const boundary = (kind: string): string => `=_${kind}_${++boundaries}`;

  const html = message.html === null ? null : declaringUtf8(message.html);
  const references = html === null ? '' : html.toLowerCase();
  const isEmbedded = (attachment: AttachmentInfo): boolean => {
    const contentId = contentIdOf(attachment)?.slice(1, -1).toLowerCase();
    if (!attachment.inline || contentId === undefined || html === null) return false;
    return (
      references.includes(`cid:${contentId}`) ||
      references.includes(`cid:${encodeURIComponent(contentId).toLowerCase()}`)
    );
  };
  const embedded = message.attachments.filter(isEmbedded);
  const attached = message.attachments.filter((attachment) => !embedded.includes(attachment));

  let body: Entity | null = null;
  if (html !== null) {
    body = textEntity('html', html);
    if (embedded.length > 0) {
      const parts = [body];
      for (const attachment of embedded) parts.push(await attachmentEntity(attachment, 'inline', read));
      body = multipart('related', boundary('related'), parts, [parameter('type', 'text/html')]);
    }
  }
  if (message.text !== null) {
    const text = textEntity('plain', message.text);
    body = body === null ? text : multipart('alternative', boundary('alternative'), [text, body]);
  }
  if (attached.length > 0) {
    const parts = body === null ? [] : [body];
    for (const attachment of attached) parts.push(await attachmentEntity(attachment, 'attachment', read));
    body = multipart('mixed', boundary('mixed'), parts);
  }
  const root = body ?? textEntity('plain', '');
  const parts: BlobPart[] = [];
  // Neighbouring strings are joined: a Blob of few large parts costs less than one of many small ones.
  for (const part of [messageHeaders(message).join(''), root.headers.join(''), CRLF, ...root.body]) {
    const previous = parts[parts.length - 1];
    if (typeof part === 'string' && typeof previous === 'string') parts[parts.length - 1] = previous + part;
    else parts.push(part);
  }
  return new Blob(parts, { type: EML_TYPE });
}

/** The same bytes, labelled as a mail message. */
function asEml(source: Blob): Blob {
  return source.type === EML_TYPE ? source : source.slice(0, source.size, EML_TYPE);
}

/** The message as an .eml: its original bytes when the mailbox kept them, otherwise built from the model. */
export async function emlOf(mailbox: Mailbox, message: MailMessage, read: AttachmentReader): Promise<Blob> {
  const source = await mailbox.source(message.id);
  return source === null ? buildEml(message, read) : asEml(source);
}

/**
 * One message as an .eml file that other mail programs open.
 *
 * When the mailbox keeps the original source (mbox, eml) those bytes are returned unchanged.
 * Otherwise a MIME message is built from what the source recorded: the headers Date, From, To,
 * Cc, Bcc, Reply-To, Subject, Message-ID, In-Reply-To and References, the text and HTML bodies
 * in UTF-8, inline images, and the attachments in base64. The HTML is carried as stored but for
 * one thing: a charset named in a <meta> tag is set to UTF-8, which is what the body now is.
 * Attachments are encoded a chunk at a time, so the size of the largest one does not decide how
 * much memory is needed. The same message always gives the same bytes.
 */
export async function messageToEml(mailbox: Mailbox, messageId: string): Promise<Blob> {
  const source = await mailbox.source(messageId);
  if (source !== null) return asEml(source);
  const message = await mailbox.message(messageId);
  return buildEml(message, (attachment) => mailbox.attachment(messageId, attachment.id));
}
