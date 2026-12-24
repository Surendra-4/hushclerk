import { createZip } from '@odt/zip';
import type { ZipInput } from '@odt/zip';

/*
 * Writes archives shaped like the ones Outlook for Mac exports: the same entry order and
 * directory entries, everything stored, and message files with the elements, attributes and
 * number formats found in archives from Outlook 2016 and Outlook 16.112. Real exports are
 * people's mailboxes, so the cases no public sample covers are built here.
 */

export interface SyntheticAddress {
  name?: string;
  address?: string;
}

export interface SyntheticAttachment {
  name: string;
  contentType: string;
  data: Uint8Array | Blob;
  contentId?: string;
  /** What the message says the entry is called, when that should differ from its real name. */
  spellUrl?: (entryName: string) => string;
}

export interface SyntheticMessage {
  subject?: string;
  from?: SyntheticAddress;
  sender?: SyntheticAddress;
  to?: SyntheticAddress[];
  cc?: SyntheticAddress[];
  bcc?: SyntheticAddress[];
  replyTo?: SyntheticAddress[];
  /** `2024-03-09T17:55:40`: UTC, as Outlook writes it. */
  sent?: string;
  received?: string;
  messageId?: string;
  /** Goes into both body elements, with the has-HTML flag set, as Outlook writes an HTML message. */
  html?: string;
  /** Goes into both body elements when there is no `html`. */
  text?: string;
  attachments?: SyntheticAttachment[];
  /** Text of further elements by name, replacing what the fields above give; null leaves one out. */
  elements?: Record<string, string | null>;
}

export interface SyntheticFolder {
  /** Path below the store's messages directory, such as `Inbox/Projects`. */
  path: string;
  /** Messages in stored order, taken one at a time. Bytes are written as the message file, untouched. */
  messages?: Iterable<SyntheticMessage | Uint8Array>;
}

export interface SyntheticStore {
  /** `Local` for "On My Computer", or `Accounts/<address>`. */
  root: string;
  folders: SyntheticFolder[];
}

const MESSAGES = 'com.microsoft.__Messages';
const ATTACHMENTS = 'com.microsoft.__Attachments';

const utf8 = new TextEncoder();

/**
 * Outlook escapes the markup characters and nothing else; a line break stays a literal CR LF.
 * The escapers in @odt/xml write CR as a reference and drop control characters, so they would
 * not produce what Outlook does.
 */
function escapeText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAttr(text: string): string {
  return escapeText(text).replace(/"/g, '&quot;');
}

function element(name: string, content: string): string {
  return `<${name} xml:space="preserve">${content}</${name}>`;
}

function addressList(addresses: readonly SyntheticAddress[]): string {
  return addresses
    .map(({ name, address }) => {
      const addressAttr = address === undefined ? '' : ` OPFContactEmailAddressAddress="${escapeAttr(address)}"`;
      const nameAttr = name === undefined ? '' : ` OPFContactEmailAddressName="${escapeAttr(name)}"`;
      const attributes = `${addressAttr}${nameAttr} OPFContactEmailAddressType="0"`;
      return `<emailAddress xml:space="preserve"${attributes}></emailAddress>`;
    })
    .join('');
}

function sizeOf(data: Uint8Array | Blob): number {
  return data instanceof Blob ? data.size : data.length;
}

/**
 * Outlook states the size of an attachment as encoded for transfer (base64 in lines of 72), in
 * scientific notation: 37440 bytes are written as `5.0614E4`.
 */
function statedSize(size: number): string {
  const encoded = Math.ceil(size / 3) * 4;
  return (encoded + Math.ceil(encoded / 72)).toExponential().replace('e+', 'E');
}

function attachmentList(attachments: readonly SyntheticAttachment[], urls: readonly string[]): string {
  return attachments
    .map(({ name, contentType, contentId, data }, index) => {
      const dot = name.lastIndexOf('.');
      const attributes = [
        ['OPFAttachmentContentExtension', dot < 0 ? '' : name.slice(dot + 1)],
        ['OPFAttachmentContentFileSize', statedSize(sizeOf(data))],
        ...(contentId === undefined ? [] : [['OPFAttachmentContentID', contentId]]),
        ['OPFAttachmentContentType', contentType],
        ['OPFAttachmentName', name],
        ['OPFAttachmentURL', urls[index]],
      ];
      const written = attributes.map(([key, value]) => ` ${key}="${escapeAttr(value)}"`).join('');
      return `<messageAttachment xml:space="preserve"${written}></messageAttachment>`;
    })
    .join('');
}

/** A message file. `attachmentUrls` are the archive paths of the message's attachments, in order. */
export function messageXml(message: SyntheticMessage, attachmentUrls: readonly string[] = []): string {
  const body = message.html ?? message.text;
  const written: Record<string, string | null | undefined> = {
    OPFMessageCopyAttachmentList:
      message.attachments === undefined || message.attachments.length === 0
        ? undefined
        : attachmentList(message.attachments, attachmentUrls),
    OPFMessageCopyBCCAddresses: message.bcc && addressList(message.bcc),
    OPFMessageCopyBody: body === undefined ? undefined : escapeText(body),
    OPFMessageCopyCCAddresses: message.cc && addressList(message.cc),
    OPFMessageCopyFromAddresses: message.from && addressList([message.from]),
    OPFMessageCopyGetFlagStatus: '0',
    OPFMessageCopyHTMLBody: body === undefined ? undefined : escapeText(body),
    OPFMessageCopyMessageID: message.messageId && escapeText(message.messageId),
    OPFMessageCopyModDate: '2024-03-10T08:00:00',
    OPFMessageCopyReceivedTime: message.received,
    OPFMessageCopyReplyToAddresses: message.replyTo && addressList(message.replyTo),
    OPFMessageCopySenderAddress: message.sender && addressList([message.sender]),
    OPFMessageCopySentTime: message.sent,
    OPFMessageCopySubject: message.subject && escapeText(message.subject),
    OPFMessageCopyThreadTopic: message.subject && escapeText(message.subject),
    OPFMessageCopyToAddresses: message.to && addressList(message.to),
    OPFMessageGetCalendarAcceptStatus: '0',
    OPFMessageGetHasHTML: message.html === undefined ? '0E0' : '1E0',
    OPFMessageGetHasRichText: message.html === undefined ? '0E0' : '1E0',
    OPFMessageGetInferenceClassification: '-1',
    OPFMessageGetIsRead: '1E0',
    OPFMessageGetMentionedMe: '0E0',
    OPFMessageGetOverrideEncoding: '0E0',
    OPFMessageGetPriority: '3',
    OPFMessageGetSendReadReceipt: '-1',
    OPFMessageGetWasSent: '0E0',
    OPFMessageIsCalendarMessage: '0',
    OPFMessageIsOutgoing: '0E0',
    OPFMessageIsOutgoingMeetingResponse: '0',
  };
  for (const [name, text] of Object.entries(message.elements ?? {})) {
    written[name] = text === null ? null : escapeText(text);
  }
  // Outlook writes the elements of a message in alphabetical order.
  const elements = Object.keys(written)
    .sort()
    .map((name) => {
      const content = written[name];
      return content === null || content === undefined ? '' : element(name, content);
    });
  return `<emails xml:space="preserve" elementCount="1">${element('email', elements.join(''))}</emails>`;
}

function file(name: string, content: string): ZipInput {
  return { name, data: utf8.encode(content) };
}

function directory(name: string): ZipInput {
  return { name, data: new Uint8Array(0) };
}

/** A file of items other than mail: a root element holding one item with a few fields. */
function itemFile(root: string, item: string, fields: Record<string, string>): string {
  const content = Object.entries(fields)
    .map(([name, text]) => element(name, text))
    .join('');
  return `<${root} xml:space="preserve" elementCount="1">${element(item, content)}</${root}>`;
}

/** What Outlook exports next to the mail of a store, one file for each kind of item. */
const OTHER_ITEMS: readonly (readonly [folder: string, name: string, content: string])[] = [
  ['Address Book', 'Contacts.xml', itemFile('contacts', 'contact', { OPFContactCopyDisplayName: 'Ada Example' })],
  [
    'Calendar',
    'Calendar.xml',
    itemFile('appointments', 'appointment', {
      OPFCalendarEventCopyStartTime: '2024-03-09T09:00:00',
      OPFCalendarEventCopySummary: 'Review',
    }),
  ],
  ['Tasks', 'Tasks.xml', itemFile('tasks', 'task', { OPFTaskCopyName: 'File the report' })],
  ['Notes', 'Notes.xml', itemFile('notes', 'note', { OPFNoteCopyTitle: 'Remember' })],
];

const CATEGORIES =
  '<categories elementCount="1"><category xml:space="preserve"' +
  ' OPFCategoryCopyBackgroundColor="r:0.89 g:0.15 b:0.15" OPFCategoryCopyName="Family"></category></categories>';

function* otherItems(root: string, [folder, name, content]: (typeof OTHER_ITEMS)[number]): Generator<ZipInput> {
  // Only the calendar has a directory for attachments, and it comes before the calendar's own.
  if (folder === 'Calendar') yield directory(`${root}/${folder}/${ATTACHMENTS}/`);
  yield directory(`${root}/${folder}/`);
  yield file(`${root}/${folder}/${name}`, content);
}

/** `serial` numbers the messages of the whole archive, for the ones that bring no Message-ID. */
function* mailFolders(store: SyntheticStore, serial: { last: number }): Generator<ZipInput> {
  const base = `${store.root}/${MESSAGES}`;
  yield directory(`${base}/`);
  const written = new Set<string>();
  for (const folder of store.folders) {
    const segments = folder.path.split('/');
    for (let depth = 1; depth <= segments.length; depth++) {
      const path = segments.slice(0, depth).join('/');
      if (!written.has(path)) {
        written.add(path);
        yield directory(`${base}/${path}/`);
      }
    }
    const here = `${base}/${folder.path}`;
    let index = 0;
    for (const message of folder.messages ?? []) {
      // A folder that has messages has an attachments directory, attachments or not.
      if (index === 0) yield directory(`${here}/${ATTACHMENTS}/`);
      const name = `${here}/message_${String(index).padStart(5, '0')}.xml`;
      index += 1;
      if (message instanceof Uint8Array) {
        yield { name, data: message };
        continue;
      }
      serial.last += 1;
      const messageId = message.messageId ?? `${String(serial.last).padStart(8, '0')}@synthetic.example`;
      const urls: string[] = [];
      // An attachment is named after its message and comes before it in the archive.
      for (const [position, attachment] of (message.attachments ?? []).entries()) {
        const entryName = `${here}/${ATTACHMENTS}/${messageId}_${String(position).padStart(4, '0')}`;
        urls.push(attachment.spellUrl === undefined ? entryName : attachment.spellUrl(entryName));
        yield { name: entryName, data: attachment.data };
      }
      yield file(name, messageXml({ ...message, messageId }, urls));
    }
  }
}

/** The entries of an archive holding `stores`, in the order Outlook writes them. */
export function* olmEntries(stores: readonly SyntheticStore[]): Generator<ZipInput> {
  yield file('Categories.xml', CATEGORIES);
  const local = stores.filter((store) => store.root === 'Local');
  const accounts = stores.filter((store) => store.root !== 'Local');
  for (const item of OTHER_ITEMS) {
    yield* otherItems('Local', item);
    // Outlook writes this directory entry again after each kind of item, accounts or not.
    yield directory('Accounts/');
    for (const account of accounts) yield* otherItems(account.root, item);
  }
  const serial = { last: 0 };
  for (const store of local) yield* mailFolders(store, serial);
  yield directory('Accounts/');
  for (const account of accounts) yield* mailFolders(account, serial);
}

/** An archive holding `stores`, with the contacts, calendar, tasks and notes of a real export. */
export function buildOlm(stores: readonly SyntheticStore[]): Promise<Blob> {
  return createZip(olmEntries(stores));
}
