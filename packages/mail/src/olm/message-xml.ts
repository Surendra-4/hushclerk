import { parseXml } from '@odt/xml';
import type { XmlNode } from '@odt/xml';
import { cleanContentId } from '../mime/content-ids';
import { unnamedAttachment } from '../mime/media-types';
import type { MailAddress } from '../model';
import { OlmError } from './error';
import { parseOlmFlag, parseOlmTime } from './values';

/*
 * A message file, as Outlook 2016 and Outlook 16.112 write it. There is one <email> per file,
 * its children are in alphabetical order, and a field the message has no value for is left out:
 *
 *   <emails xml:space="preserve" elementCount="1"><email xml:space="preserve">
 *     <OPFMessageCopyAttachmentList>
 *       <messageAttachment OPFAttachmentName="a.pdf" OPFAttachmentContentType="application/pdf"
 *           OPFAttachmentContentID="…" OPFAttachmentURL="Local/…/com.microsoft.__Attachments/…_0000"/>
 *     </OPFMessageCopyAttachmentList>
 *     <OPFMessageCopyBody>…</OPFMessageCopyBody>
 *     <OPFMessageCopyCCAddresses>
 *       <emailAddress OPFContactEmailAddressAddress="a@b.c" OPFContactEmailAddressName="A"/>
 *     </OPFMessageCopyCCAddresses>
 *     <OPFMessageCopyFromAddresses>…  <OPFMessageCopyHTMLBody>…  <OPFMessageCopyMessageID>…
 *     <OPFMessageCopyReceivedTime>…  <OPFMessageCopySentTime>…  <OPFMessageCopySubject>…
 *     <OPFMessageCopyToAddresses>…  <OPFMessageGetHasHTML>1E0</OPFMessageGetHasHTML>
 *   </email></emails>
 *
 * BCC, reply-to, in-reply-to, references and meeting data appear in none of the archives this was
 * checked against. Their names come from the schema in teverett/OLMReader, which was derived
 * from real exports, and from the readers in guardian/giant and PeterWarrington/olm-convert.
 */
const BODY = 'OPFMessageCopyBody';
const HTML_BODY = 'OPFMessageCopyHTMLBody';

/** What a message says about one of its attachments. */
export interface OlmAttachment {
  fileName: string;
  contentType: string;
  contentId: string | null;
  /** Path of the attachment's bytes inside the archive, as the message spells it. */
  url: string;
}

/** Everything about a message except its bodies. */
export interface OlmHeader {
  subject: string;
  from: MailAddress | null;
  to: MailAddress[];
  cc: MailAddress[];
  bcc: MailAddress[];
  replyTo: MailAddress[];
  /** When the message was sent, falling back to when it was received. */
  date: Date | null;
  /** Message ids are in their `<id>` form, as the readers of the other mail formats give them. */
  messageId: string | null;
  inReplyTo: string | null;
  references: string[];
  attachments: OlmAttachment[];
}

export interface OlmMessage extends OlmHeader {
  text: string | null;
  html: string | null;
}

type Fields = ReadonlyMap<string, XmlNode>;

/**
 * Where the content of the element called `name` starts and ends, found by plain search. Bodies
 * are written as escaped text, so the first closing tag after the opening one is the body's own.
 */
function contentRange(xml: string, name: string): [start: number, end: number] | null {
  const open = `<${name}`;
  for (let at = xml.indexOf(open); at >= 0; at = xml.indexOf(open, at + 1)) {
    const after = xml.charCodeAt(at + open.length);
    // The name ends at ">" (62), "/" (47) or white space; anything else is a longer name.
    if (after !== 62 && after !== 47 && after > 32) continue;
    const tagEnd = xml.indexOf('>', at);
    if (tagEnd < 0 || xml.charCodeAt(tagEnd - 1) === 47) return null;
    const close = xml.indexOf(`</${name}`, tagEnd);
    return close < 0 ? null : [tagEnd + 1, close];
  }
  return null;
}

/** The message file with its two bodies emptied. */
function withoutBodies(xml: string): string {
  const ranges = [contentRange(xml, BODY), contentRange(xml, HTML_BODY)]
    .filter((range) => range !== null)
    .sort(([a], [b]) => a - b);
  let kept = '';
  let from = 0;
  for (const [start, end] of ranges) {
    kept += xml.slice(from, start);
    from = end;
  }
  return kept + xml.slice(from);
}

function emailFields(xml: string): Fields {
  const root = parseXml(xml);
  const email = root.local === 'email' ? root : root.children.find(({ local }) => local === 'email');
  if (email === undefined) throw new OlmError('damaged', 'The message file holds no email');
  const fields = new Map<string, XmlNode>();
  for (const child of email.children) {
    if (!fields.has(child.local)) fields.set(child.local, child);
  }
  return fields;
}

function textOf(fields: Fields, name: string): string {
  return fields.get(name)?.text ?? '';
}

function attribute(node: XmlNode, name: string): string {
  const value: string | undefined = node.attrs[name];
  return value ?? '';
}

/**
 * A header value on one line. Exports are reported to hold control characters just as the mail
 * had them, which XML does not allow and a header cannot carry; each run of them and of white
 * space, line breaks included, becomes a space.
 */
function oneLine(value: string): string {
  return value.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim();
}

/**
 * The message ids in a Message-ID, In-Reply-To or References value, each in its `<id>` form.
 * Outlook stores a Message-ID without its angle brackets.
 */
function messageIds(value: string): string[] {
  const bracketed = value.match(/<[^<>\s]+>/g);
  if (bracketed !== null) return bracketed;
  return value
    .split(/[\s,\u0000-\u001f\u007f]+/)
    .filter((token) => token !== '')
    .map((token) => `<${token}>`);
}

function toAddress(node: XmlNode): MailAddress {
  const address = oneLine(attribute(node, 'OPFContactEmailAddressAddress'));
  let name = oneLine(attribute(node, 'OPFContactEmailAddressName'));
  // Mail imported from another system can carry the whole `"Name" <address>` form as the name.
  const wrapped = /^(.*?)\s*<([^<>]*)>$/.exec(name);
  if (wrapped !== null && wrapped[2] === address) name = wrapped[1];
  // A name can also arrive in quotes, the way Outlook shows a correspondent it has no name for.
  name = name.replace(/^(["'])(.*)\1$/, '$2').trim();
  return { name: name.toLowerCase() === address.toLowerCase() ? '' : name, address };
}

function addresses(fields: Fields, name: string): MailAddress[] {
  const list = fields.get(name);
  if (list === undefined) return [];
  return list.children
    .filter(({ local }) => local === 'emailAddress')
    .map(toAddress)
    .filter((entry) => entry.name !== '' || entry.address !== '');
}

function timeOf(fields: Fields, name: string): Date | null {
  return parseOlmTime(textOf(fields, name));
}

function attachmentsOf(fields: Fields): OlmAttachment[] {
  const list = fields.get('OPFMessageCopyAttachmentList');
  const attachments = (list?.children ?? [])
    .filter(({ local }) => local === 'messageAttachment')
    .map((node, index): OlmAttachment => {
      const contentType = oneLine(attribute(node, 'OPFAttachmentContentType')) || 'application/octet-stream';
      return {
        fileName: oneLine(attribute(node, 'OPFAttachmentName')) || unnamedAttachment(contentType, index + 1),
        contentType,
        contentId: cleanContentId(attribute(node, 'OPFAttachmentContentID')),
        url: attribute(node, 'OPFAttachmentURL'),
      };
    });
  // A meeting invitation names the archive path of its calendar file here.
  const meeting = textOf(fields, 'OPFMessageCopyMeetingData').trim();
  if (/\.ics$/i.test(meeting)) {
    attachments.push({ fileName: 'meeting.ics', contentType: 'text/calendar', contentId: null, url: meeting });
  }
  return attachments;
}

function headerOf(fields: Fields): OlmHeader {
  // "From" is the author and "Sender" whoever sent it on their behalf; a message can have either.
  const from = addresses(fields, 'OPFMessageCopyFromAddresses').at(0);
  const sender = addresses(fields, 'OPFMessageCopySenderAddress').at(0);
  return {
    subject: oneLine(textOf(fields, 'OPFMessageCopySubject')),
    from: from ?? sender ?? null,
    to: addresses(fields, 'OPFMessageCopyToAddresses'),
    cc: addresses(fields, 'OPFMessageCopyCCAddresses'),
    bcc: addresses(fields, 'OPFMessageCopyBCCAddresses'),
    replyTo: addresses(fields, 'OPFMessageCopyReplyToAddresses'),
    date: timeOf(fields, 'OPFMessageCopySentTime') ?? timeOf(fields, 'OPFMessageCopyReceivedTime'),
    messageId: messageIds(textOf(fields, 'OPFMessageCopyMessageID')).at(0) ?? null,
    inReplyTo: messageIds(textOf(fields, 'OPFMessageCopyInReplyTo')).at(0) ?? null,
    references: messageIds(textOf(fields, 'OPFMessageCopyReferences')),
    attachments: attachmentsOf(fields),
  };
}

function startsLikeHtml(text: string): boolean {
  return /^\s*<(?:!--|!doctype\s+html\b|(?:html|head|body|meta|div|p|table|span|font|style)\b)/i.test(text);
}

/**
 * Outlook writes one body into both elements: the HTML when the message has it, the plain text
 * when it does not, and OPFMessageGetHasHTML says which. A plain-text message can consist of
 * HTML source that its sender mailed as text, so the flag decides, not the look of the body.
 * Without the flag, or with two bodies that differ, the elements are taken at their names.
 */
function bodiesOf(fields: Fields): Pick<OlmMessage, 'text' | 'html'> {
  const body = textOf(fields, BODY);
  const htmlBody = textOf(fields, HTML_BODY);
  const hasHtml = parseOlmFlag(textOf(fields, 'OPFMessageGetHasHTML'));
  if (body === '' || htmlBody === '' || body === htmlBody) {
    const content = htmlBody || body;
    if (content === '') return { text: null, html: null };
    return (hasHtml ?? startsLikeHtml(content)) ? { text: null, html: content } : { text: content, html: null };
  }
  return { text: body, html: hasHtml === true || startsLikeHtml(htmlBody) ? htmlBody : null };
}

/**
 * Reads a message file without its bodies. They are cut out of the text before it is parsed, so
 * the cost of listing a message does not grow with its size.
 */
export function readHeader(xml: string): OlmHeader {
  return headerOf(emailFields(withoutBodies(xml)));
}

/** Reads a whole message file. */
export function readMessage(xml: string): OlmMessage {
  const fields = emailFields(xml);
  return { ...headerOf(fields), ...bodiesOf(fields) };
}
