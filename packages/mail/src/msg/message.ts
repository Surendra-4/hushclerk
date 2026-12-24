import type { AttachmentInfo, MailAddress } from '../model';
import { cleanContentId, referencedContentIds } from '../mime/content-ids';
import { mediaTypeOf, messageFileName, unnamedAttachment } from '../mime/media-types';
import { messageIds, parseMime } from '../mime/parse';
import type { ParsedMail, ParsedSummary } from '../mime/parsed-mail';
import { openCompoundFile } from './cfb';
import type { CfbEntry, CompoundFile } from './cfb';
import { WESTERN_CODE_PAGE, codePageOfLocale, decodeCodePage } from './code-pages';
import { embeddedMessageFile } from './embedded';
import { MsgError } from './error';
import {
  HEADER_OF_EMBEDDED_MESSAGE,
  HEADER_OF_MESSAGE,
  HEADER_OF_RECIPIENT_OR_ATTACHMENT,
  Properties,
  hasProperties,
} from './properties';
import { decompressRtf } from './rtf-compression';
import { htmlFromRtf } from './rtf-html';

/* The MAPI properties read here, by id ([MS-OXPROPS]). */
const MESSAGE_CLASS = 0x001a;
const SUBJECT = 0x0037;
const CLIENT_SUBMIT_TIME = 0x0039;
const SENT_REPRESENTING_NAME = 0x0042;
const SENT_REPRESENTING_ADDRESS = 0x0065;
const TRANSPORT_HEADERS = 0x007d;
const RECIPIENT_TYPE = 0x0c15;
const SENDER_NAME = 0x0c1a;
const SENDER_ADDRESS = 0x0c1f;
const DISPLAY_BCC = 0x0e02;
const DISPLAY_CC = 0x0e03;
const DISPLAY_TO = 0x0e04;
const MESSAGE_DELIVERY_TIME = 0x0e06;
const BODY = 0x1000;
const RTF_COMPRESSED = 0x1009;
const HTML = 0x1013;
const INTERNET_MESSAGE_ID = 0x1035;
const INTERNET_REFERENCES = 0x1039;
const IN_REPLY_TO_ID = 0x1042;
const DISPLAY_NAME = 0x3001;
const EMAIL_ADDRESS = 0x3003;
const ATTACH_DATA = 0x3701;
const ATTACH_FILENAME = 0x3704;
const ATTACH_LONG_FILENAME = 0x3707;
const ATTACH_MIME_TAG = 0x370e;
const ATTACH_CONTENT_ID = 0x3712;
const SMTP_ADDRESS = 0x39fe;
const INTERNET_CODE_PAGE = 0x3fde;
const MESSAGE_LOCALE_ID = 0x3ff1;
const MESSAGE_CODE_PAGE = 0x3ffd;
const SENDER_SMTP_ADDRESS = 0x5d01;
const SENT_REPRESENTING_SMTP_ADDRESS = 0x5d02;
const RECIPIENT_DISPLAY_NAME = 0x5ff6;

const RECIPIENT_STORAGES = '__RECIP_VERSION1.0_#';
const ATTACHMENT_STORAGES = '__ATTACH_VERSION1.0_#';

const OUTLOOK_MESSAGE_TYPE = 'application/vnd.ms-outlook';

const strictUtf8 = new TextDecoder('utf-8', { fatal: true });

/** One attachment and the way to its bytes, which are not read until they are wanted. */
interface Attachment {
  info: Omit<AttachmentInfo, 'id' | 'inline'>;
  read(): Uint8Array<ArrayBuffer>;
}

/** What a list row needs, and what the rest of a message is read from. */
interface OpenedMessage {
  properties: Properties;
  /** The message's Internet headers, when it came in from the Internet. */
  headers: ParsedMail | null;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  attachments: Attachment[];
  /** The signed content of a clear-signed message, which holds its real body and attachments. */
  signed: ParsedMail | null;
}

/** What a list row shows of the message in a .msg file. Throws MsgError. */
export async function summarizeMsg(bytes: Uint8Array<ArrayBuffer>): Promise<ParsedSummary> {
  const message = await openMessage(bytes);
  return {
    subject: subjectOf(message.properties),
    from: message.from,
    to: message.to,
    date: dateOf(message),
    attachmentCount: (message.signed?.attachments ?? message.attachments).length,
  };
}

/** The message in a .msg file. Attachments are read from `bytes` when their content is asked for. Throws MsgError. */
export async function readMsg(bytes: Uint8Array<ArrayBuffer>): Promise<ParsedMail> {
  const message = await openMessage(bytes);
  const { properties, headers, signed } = message;

  const html = signed === null ? htmlOf(properties) : signed.html;
  const text = signed === null ? properties.text(BODY) : signed.text;
  const shown = html === null ? new Set<string>() : referencedContentIds(html);
  const references = messageIds(properties.text(INTERNET_REFERENCES));

  return {
    subject: subjectOf(properties),
    from: message.from,
    to: message.to,
    cc: message.cc,
    bcc: message.bcc,
    replyTo: headers?.replyTo ?? [],
    date: dateOf(message),
    messageId: messageIds(properties.text(INTERNET_MESSAGE_ID))[0] ?? headers?.messageId ?? null,
    inReplyTo: messageIds(properties.text(IN_REPLY_TO_ID))[0] ?? headers?.inReplyTo ?? null,
    references: references.length > 0 ? references : (headers?.references ?? []),
    // Outlook stores text with CRLF; the model's text has plain line feeds, whatever the source.
    text: text === null || text === '' ? null : text.replace(/\r\n/g, '\n'),
    html,
    attachments:
      signed?.attachments ??
      message.attachments.map(({ info }, index) => ({
        id: String(index),
        ...info,
        inline: info.contentId !== null && shown.has(info.contentId),
      })),
    content: (index) => (signed === null ? message.attachments[index].read() : signed.content(index)),
  };
}

async function openMessage(bytes: Uint8Array<ArrayBuffer>): Promise<OpenedMessage> {
  const file = openCompoundFile(bytes);
  // Old Word and Excel documents are compound files too; only a message has a property stream at the top.
  if (!hasProperties(file.root)) throw new MsgError('not-msg', 'The file is not an Outlook message.');
  const properties = messageProperties(file, file.root, HEADER_OF_MESSAGE, WESTERN_CODE_PAGE);
  const headers = await transportHeaders(properties);
  const attachments = attachmentsOf(file, file.root, properties.codePage);
  return {
    properties,
    headers,
    from: senderOf(properties, headers),
    ...recipientsOf(file, properties, headers),
    attachments,
    signed: await signedContent(properties, attachments),
  };
}

/**
 * The properties of a message, with the code page of its 8-bit text settled. Messages written
 * before Outlook stored Unicode name it themselves or, more often, only name their language.
 */
function messageProperties(file: CompoundFile, storage: CfbEntry, headerSize: number, inherited: number): Properties {
  const properties = new Properties(file, storage, headerSize, inherited);
  const locale = properties.int32(MESSAGE_LOCALE_ID);
  properties.codePage = properties.int32(MESSAGE_CODE_PAGE) ?? (locale === null ? inherited : codePageOfLocale(locale));
  return properties;
}

/** The recipient or attachment storages of a message, in the order of their numbers. */
function objectsOf(storage: CfbEntry, prefix: string): CfbEntry[] {
  const found: { number: number; entry: CfbEntry }[] = [];
  for (const [name, entry] of storage.children ?? []) {
    if (name.startsWith(prefix) && hasProperties(entry)) {
      found.push({ number: Number.parseInt(name.slice(prefix.length), 16), entry });
    }
  }
  return found.sort((a, b) => a.number - b.number).map(({ entry }) => entry);
}

function subjectOf(properties: Properties): string {
  // Outlook 97 to 2002 put a marker in front of the subject: U+0001 and the length of its "RE: " prefix.
  const subject = (properties.text(SUBJECT) ?? '').replace(/^\u0001[\s\S]/, '');
  return subject.replace(/\s+/g, ' ').trim();
}

/** The first of the values that is not empty. */
function firstText(...values: (string | null | undefined)[]): string | null {
  return values.find((value) => value !== null && value !== undefined && value.trim() !== '') ?? null;
}

/** Whether two values are the same but for case; null when either is missing, so nothing can be said. */
function sameWhenKnown(left: string | null, right: string | null): boolean | null {
  const a = (left ?? '').trim().toLowerCase();
  const b = (right ?? '').trim().toLowerCase();
  return a === '' || b === '' ? null : a === b;
}

/** When the message was sent, failing that when it was delivered, failing that what its headers say. */
function dateOf(message: OpenedMessage): Date | null {
  const { properties, headers } = message;
  return properties.time(CLIENT_SUBMIT_TIME) ?? properties.time(MESSAGE_DELIVERY_TIME) ?? headers?.date ?? null;
}

/** The Internet headers a received message was delivered with. */
async function transportHeaders(properties: Properties): Promise<ParsedMail | null> {
  // Outlook 2003 put a title line above the headers; nothing in front of the first field is a header.
  const text = (properties.text(TRANSPORT_HEADERS) ?? '').replace(/^(?:(?![!-9;-~]+:)[^\n]*\n)*/, '');
  if (text.trim() === '') return null;
  try {
    return await parseMime(`${text.trimEnd()}\r\n\r\n`);
  } catch {
    // Headers no parser will take: the message's own properties have to do.
    return null;
  }
}

/** Whether a value is an Internet address, as opposed to the X.500 name Exchange knows its own users by. */
function smtpAddress(value: string | null | undefined): string | null {
  const address = (value ?? '').trim().replace(/^'(.*)'$/, '$1');
  return /^[^\s/@][^\s@]*@[^\s@]+$/.test(address) ? address : null;
}

function firstSmtpAddress(...candidates: (string | null | undefined)[]): string | null {
  for (const candidate of candidates) {
    const address = smtpAddress(candidate);
    if (address !== null) return address;
  }
  return null;
}

/**
 * A name and an address as the model has them. Outlook shows a correspondent it has no name for
 * as the address, often in single quotes, and stores that as the name; such a name is none.
 */
function mailAddress(name: string | null, address: string | null): MailAddress | null {
  const shown = (name ?? '').trim().replace(/^'(.*)'$/, '$1');
  const known = address ?? smtpAddress(shown) ?? '';
  if (shown === '' && known === '') return null;
  return { name: shown.toLowerCase() === known.toLowerCase() ? '' : shown, address: known };
}

/**
 * Who the message is from. Exchange stores its own users under an X.500 name; the Internet
 * address is then in a property of its own or in the transport headers. The sender properties
 * name the same person as the "sent representing" ones unless a delegate sent the message.
 */
function senderOf(properties: Properties, headers: ParsedMail | null): MailAddress | null {
  const representingName = properties.text(SENT_REPRESENTING_NAME);
  const senderName = properties.text(SENDER_NAME);
  const representing = properties.text(SENT_REPRESENTING_ADDRESS);
  const sender = properties.text(SENDER_ADDRESS);
  // Names are compared first: one person's two addresses may be written differently, X.500 here and Internet there.
  const samePerson = sameWhenKnown(representingName, senderName) ?? sameWhenKnown(representing, sender) ?? true;
  const name = firstText(representingName, senderName, headers?.from?.name);
  const address = firstSmtpAddress(
    properties.text(SENT_REPRESENTING_SMTP_ADDRESS),
    representing,
    headers?.from?.address,
    samePerson ? properties.text(SENDER_SMTP_ADDRESS) : null,
    samePerson ? sender : null,
  );
  return mailAddress(name, address);
}

const TO = 1;
const CC = 2;
const BCC = 3;

function recipientsOf(
  file: CompoundFile,
  properties: Properties,
  headers: ParsedMail | null,
): Pick<OpenedMessage, 'to' | 'cc' | 'bcc'> {
  const lists = new Map<number, MailAddress[]>([
    [TO, []],
    [CC, []],
    [BCC, []],
  ]);
  const fromHeaders = [...(headers?.to ?? []), ...(headers?.cc ?? [])];

  const storages = objectsOf(file.root, RECIPIENT_STORAGES);
  for (const storage of storages) {
    const recipient = new Properties(file, storage, HEADER_OF_RECIPIENT_OR_ATTACHMENT, properties.codePage);
    const name = firstText(recipient.text(DISPLAY_NAME), recipient.text(RECIPIENT_DISPLAY_NAME));
    const sameName = name?.trim().toLowerCase();
    const address =
      firstSmtpAddress(recipient.text(SMTP_ADDRESS), recipient.text(EMAIL_ADDRESS), name) ??
      // An Exchange recipient without an Internet address of its own: the headers name it the same way.
      fromHeaders.find((entry) => entry.name !== '' && entry.name.toLowerCase() === sameName)?.address ??
      null;
    const entry = mailAddress(name, address);
    // The low bits say To, Cc or Bcc; the high bits are flags.
    if (entry !== null) lists.get((recipient.int32(RECIPIENT_TYPE) ?? TO) & 0xf)?.push(entry);
  }

  if (storages.length === 0) {
    // No recipient table: the headers have the recipients, or at least the display fields have their names.
    const named = (id: number): MailAddress[] =>
      (properties.text(id) ?? '').split(';').flatMap((name) => mailAddress(name, null) ?? []);
    return {
      to: headers?.to.length ? headers.to : named(DISPLAY_TO),
      cc: headers?.cc.length ? headers.cc : named(DISPLAY_CC),
      bcc: headers?.bcc.length ? headers.bcc : named(DISPLAY_BCC),
    };
  }
  return { to: lists.get(TO) ?? [], cc: lists.get(CC) ?? [], bcc: lists.get(BCC) ?? [] };
}

/**
 * The HTML body. Outlook keeps it as bytes in the message's Internet code page, sometimes as
 * text, and for mail it rendered itself only inside the compressed RTF body.
 */
function htmlOf(properties: Properties): string | null {
  const internetCodePage = properties.int32(INTERNET_CODE_PAGE);
  const stored = properties.bytes(HTML);
  if (stored !== null) return decodeHtml(stored, internetCodePage);
  // As 8-bit text it is in the Internet code page as well, not in the one the other strings share.
  const text = properties.text(HTML, internetCodePage ?? properties.codePage);
  if (text !== null) return text;
  const compressed = properties.bytes(RTF_COMPRESSED);
  const rtf = compressed === null ? null : decompressRtf(compressed);
  return rtf === null ? null : htmlFromRtf(rtf);
}

function decodeHtml(bytes: Uint8Array, codePage: number | null): string {
  if (codePage !== null) return decodeCodePage(bytes, codePage);
  try {
    return strictUtf8.decode(bytes);
  } catch {
    // Not UTF-8, and no code page named: Western European is what such mail usually is.
    return decodeCodePage(bytes, WESTERN_CODE_PAGE);
  }
}

function attachmentsOf(file: CompoundFile, message: CfbEntry, codePage: number): Attachment[] {
  const attachments: Attachment[] = [];
  for (const storage of objectsOf(message, ATTACHMENT_STORAGES)) {
    const properties = new Properties(file, storage, HEADER_OF_RECIPIENT_OR_ATTACHMENT, codePage);
    const stored = [ATTACH_LONG_FILENAME, ATTACH_FILENAME, DISPLAY_NAME].map((id) => properties.text(id));
    const name = (firstText(...stored) ?? '').trim();

    const attached = properties.object(ATTACH_DATA);
    if (attached !== null && hasProperties(attached)) {
      // An attached message. Outlook's name for it is not a file name ("Report (12 KB)"); its subject is.
      const subject = subjectOf(messageProperties(file, attached, HEADER_OF_EMBEDDED_MESSAGE, codePage));
      attachments.push({
        info: {
          fileName: messageFileName(subject || name, '.msg'),
          contentType: OUTLOOK_MESSAGE_TYPE,
          size: null,
          contentId: null,
        },
        read: () => embeddedMessageFile(file, attached),
      });
      continue;
    }

    const data = properties.binaryStream(ATTACH_DATA);
    // No bytes of its own: a link to a file elsewhere, or an OLE object embedded in a rich-text body.
    if (data === null) continue;
    const contentType = properties.text(ATTACH_MIME_TAG)?.trim().toLowerCase() || mediaTypeOf(name);
    attachments.push({
      info: {
        fileName: name || unnamedAttachment(contentType, attachments.length + 1),
        contentType,
        size: data.size,
        contentId: cleanContentId(properties.text(ATTACH_CONTENT_ID) ?? ''),
      },
      read: () => file.read(data),
    });
  }
  return attachments;
}

/**
 * A clear-signed message (S/MIME multipart/signed) is stored as an envelope whose one attachment
 * is the signed MIME entity. The body and the attachments a reader expects are inside it.
 */
async function signedContent(properties: Properties, attachments: Attachment[]): Promise<ParsedMail | null> {
  const [entity] = attachments;
  if (attachments.length !== 1 || !/^IPM\.Note\.SMIME\.MultipartSigned$/i.test(properties.text(MESSAGE_CLASS) ?? '')) {
    return null;
  }
  try {
    const signed = await parseMime(entity.read());
    return signed.text === null && signed.html === null && signed.attachments.length === 0 ? null : signed;
  } catch {
    // Not a MIME entity after all: the attachment is offered as the file it is.
    return null;
  }
}
