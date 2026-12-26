/**
 * Synthetic mail for the mail screen's browser test: the same handful of messages written as an
 * Outlook for Mac archive, as a Google Takeout mbox, and as loose .eml files. Nothing here is
 * anyone's real mail. The addresses that stand for the internet (tracker.example) do not resolve;
 * the test proves that they are never asked for.
 */
import { deflateSync } from 'node:zlib';
import { crc32 } from '@odt/zip';
import { buildOlm } from '../../../../packages/mail/tests/olm/support/synthetic-olm';
import type { SyntheticMessage, SyntheticStore } from '../../../../packages/mail/tests/olm/support/synthetic-olm';

export interface Person {
  name: string;
  address: string;
}

export interface SampleAttachment {
  name: string;
  contentType: string;
  data: Uint8Array<ArrayBuffer>;
  /** Makes the attachment a picture of the HTML body, shown through this content id. */
  contentId?: string;
}

export interface SampleMessage {
  subject: string;
  from: Person;
  to: Person[];
  cc?: Person[];
  /** UTC, as `2024-03-21T14:05:09`. */
  sent: string;
  text?: string;
  html?: string;
  attachments?: SampleAttachment[];
  /** The Gmail labels the message carries in the mbox. */
  labels: string;
  /** Its Message-ID, without the brackets. One of this fixture's own unless given. */
  id?: string;
}

export const ada: Person = { name: 'Ada Osei', address: 'ada.osei@northwind.example' };
export const lucia: Person = { name: 'Lucia Fernandez', address: 'lucia@contoso.example' };
export const jan: Person = { name: 'Jan Nowak', address: 'jan@contoso.example' };
export const priya: Person = { name: 'Priya Raman', address: 'priya@fabrikam.example' };

/** Where the sample mail would load things from, if it were allowed to. */
export const TRACKER = 'tracker.example';

/** A link in the sample mail. The test clicks it and nothing may be fetched. */
export const REPORT_LINK = 'https://northwind.example/reports/q3?ref=mail&quarter=3';

function chunk(type: string, data: Uint8Array): Uint8Array {
  const body = new Uint8Array(4 + data.length);
  body.set(new TextEncoder().encode(type));
  body.set(data, 4);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(body, 4);
  view.setUint32(8 + data.length, crc32(body));
  return out;
}

/** A square PNG of one colour. */
export function solidPng(size: number, [red, green, blue]: [number, number, number]): Uint8Array<ArrayBuffer> {
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, size);
  view.setUint32(4, size);
  // Eight bits a channel, RGB.
  header.set([8, 2, 0, 0, 0], 8);
  const row = new Uint8Array(1 + size * 3);
  for (let x = 0; x < size; x++) row.set([red, green, blue], 1 + x * 3);
  const pixels = new Uint8Array(row.length * size);
  for (let y = 0; y < size; y++) pixels.set(row, y * row.length);
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const png = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    png.set(part, at);
    at += part.length;
  }
  return png;
}

/** Bytes that stand for a document: the same for the same seed, and not text. */
export function noise(size: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  let state = seed >>> 0 || 1;
  for (let at = 0; at < size; at++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[at] = state;
  }
  return bytes;
}

export const LOGO: SampleAttachment = {
  name: 'logo.png',
  contentType: 'image/png',
  data: solidPng(48, [107, 70, 217]),
  contentId: 'logo@northwind.example',
};

export const FIGURES: SampleAttachment = {
  name: 'Q3 figures.xlsx',
  contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  data: noise(5_000, 11),
};

export const CONTRACT: SampleAttachment = { name: 'Contract (signed).pdf', contentType: 'application/pdf', data: noise(12_345, 7) };

/**
 * A message as marketing mail and phishing mail are written: a picture it carries, pictures and
 * styles on the internet, a link, a script, a form, and a charset that is not true.
 */
export const FIGURES_HTML = [
  '<html><head><meta charset="iso-2022-jp"><title>Quarterly figures</title>',
  '<style>',
  `@import url(https://${TRACKER}/fonts.css);`,
  '.title { color: #1f5edc; font-family: Georgia, serif; }',
  `.banner { background: url(https://${TRACKER}/banner.png); }`,
  '</style></head>',
  '<body bgcolor="#ffffff">',
  '<table width="560" cellpadding="0" cellspacing="0"><tr><td class="banner">',
  '<img src="cid:logo@northwind.example" alt="Northwind logo" width="48" height="48">',
  '<h1 class="title">Quarterly figures</h1>',
  '<p style="color: #333333; font-size: 15px">Hello Ada,</p>',
  '<p>The figures for the third quarter are attached. Revenue rose by 4% and costs fell.</p>',
  `<p><a href="${REPORT_LINK.replace(/&/g, '&amp;')}">Open the report online</a></p>`,
  `<img src="https://${TRACKER}/pixel.gif" width="1" height="1" alt="">`,
  '<script>document.title = "a script ran";</script>',
  `<form action="https://${TRACKER}/collect"><input name="email"><button>Subscribe</button></form>`,
  '<p>Regards,<br>Lucia</p>',
  '</td></tr></table>',
  '</body></html>',
].join('\r\n');

export const FIGURES_MESSAGE: SampleMessage = {
  subject: 'Quarterly figures for review',
  from: lucia,
  to: [ada],
  cc: [jan],
  sent: '2024-03-21T14:05:09',
  html: FIGURES_HTML,
  attachments: [LOGO, FIGURES],
  labels: 'Inbox,Important,Opened',
};

export const LUNCH_MESSAGE: SampleMessage = {
  subject: 'Lunch on Friday',
  from: jan,
  to: [ada],
  sent: '2024-03-20T09:30:00',
  text: 'Hello Ada,\r\n\r\nAre you free for lunch on Friday?\r\n  - the place by the station\r\n  - half past twelve\r\n\r\nJan\r\n',
  labels: 'Inbox,Unread',
};

export const CONTRACT_MESSAGE: SampleMessage = {
  subject: 'Signed contract',
  from: priya,
  to: [ada, jan],
  sent: '2024-03-19T16:45:30',
  text: 'The signed contract is attached.\r\n',
  attachments: [CONTRACT],
  labels: 'Archived,Opened,Work/Contracts',
};

const SENDERS = [lucia, jan, priya];

/** Plain messages to fill a folder: "Invoice 1001" and so on, a day apart. */
export function invoices(count: number, labels: string): SampleMessage[] {
  return Array.from({ length: count }, (_, number) => ({
    subject: `Invoice ${1001 + number}`,
    from: SENDERS[number % SENDERS.length],
    to: [ada],
    sent: new Date(Date.UTC(2024, 0, 2 + number, 8, 15)).toISOString().slice(0, 19),
    text: `Please find invoice ${1001 + number} below.\r\n\r\nAmount due: ${(number + 1) * 120}.00\r\n`,
    labels,
  }));
}

/** The inbox of the archive: three messages worth opening, then enough invoices to pass the free export limit. */
export const INBOX: SampleMessage[] = [FIGURES_MESSAGE, LUNCH_MESSAGE, CONTRACT_MESSAGE, ...invoices(37, 'Inbox,Opened')];

function olmMessage(message: SampleMessage): SyntheticMessage {
  return {
    subject: message.subject,
    from: message.from,
    to: message.to,
    cc: message.cc,
    sent: message.sent,
    received: message.sent,
    html: message.html,
    text: message.text,
    attachments: message.attachments?.map(({ name, contentType, data, contentId }) => ({ name, contentType, data, contentId })),
  };
}

/** The stores of the sample archive: one account with a few folders, and mail kept on the Mac itself. */
export const OLM_STORES: readonly SyntheticStore[] = [
  {
    root: 'Accounts/ada.osei@northwind.example',
    folders: [
      { path: 'Inbox', messages: INBOX.map(olmMessage) },
      { path: 'Inbox/Projects', messages: invoices(3, '').map(olmMessage) },
      { path: 'Sent Items', messages: [olmMessage({ ...LUNCH_MESSAGE, subject: 'Re: Lunch on Friday', from: ada, to: [jan] })] },
      { path: 'Drafts' },
    ],
  },
  { root: 'Local', folders: [{ path: 'Archive', messages: invoices(2, '').map(olmMessage) }] },
];

/** The sample mail as an Outlook for Mac archive. */
export function sampleOlm(): Promise<Blob> {
  return buildOlm(OLM_STORES);
}

/** An archive of one folder of `count` plain messages, for work that has to take a while. */
export function manyMessagesOlm(count: number): Promise<Blob> {
  const messages = invoices(count, '').map(olmMessage);
  return buildOlm([{ root: 'Accounts/ada.osei@northwind.example', folders: [{ path: 'Inbox', messages }] }]);
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function mailDate(sent: string): string {
  const date = new Date(`${sent}Z`);
  const two = (value: number): string => String(value).padStart(2, '0');
  const time = `${two(date.getUTCHours())}:${two(date.getUTCMinutes())}:${two(date.getUTCSeconds())}`;
  return `${DAYS[date.getUTCDay()]}, ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()} ${time} +0000`;
}

function base64Lines(data: Uint8Array): string {
  return (Buffer.from(data).toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');
}

const mailbox = ({ name, address }: Person): string => `${name} <${address}>`;

function attachmentPart(attachment: SampleAttachment): string {
  return [
    `Content-Type: ${attachment.contentType}; name="${attachment.name}"`,
    'Content-Transfer-Encoding: base64',
    ...(attachment.contentId === undefined ? [] : [`Content-ID: <${attachment.contentId}>`]),
    `Content-Disposition: ${attachment.contentId === undefined ? 'attachment' : 'inline'}; filename="${attachment.name}"`,
    '',
    base64Lines(attachment.data),
  ].join('\r\n');
}

/** A message as an RFC 5322 file, the way a mail program would send it. */
export function emlOf(message: SampleMessage, serial: number): string {
  const headers = [
    `From: ${mailbox(message.from)}`,
    `To: ${message.to.map(mailbox).join(', ')}`,
    ...(message.cc === undefined ? [] : [`Cc: ${message.cc.map(mailbox).join(', ')}`]),
    `Subject: ${message.subject}`,
    `Date: ${mailDate(message.sent)}`,
    `Message-ID: <${message.id ?? `sample-${serial}@contoso.example`}>`,
    'MIME-Version: 1.0',
  ];
  const body =
    message.html === undefined
      ? `Content-Type: text/plain; charset=utf-8\r\n\r\n${message.text ?? ''}`
      : `Content-Type: text/html; charset=utf-8\r\n\r\n${message.html}\r\n`;
  const inline = (message.attachments ?? []).filter((attachment) => attachment.contentId !== undefined);
  const files = (message.attachments ?? []).filter((attachment) => attachment.contentId === undefined);

  let content = body;
  if (inline.length > 0) {
    const boundary = `related-${serial}`;
    content = [
      `Content-Type: multipart/related; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      body,
      ...inline.flatMap((attachment) => [`--${boundary}`, attachmentPart(attachment)]),
      `--${boundary}--`,
      '',
    ].join('\r\n');
  }
  if (files.length > 0) {
    const boundary = `mixed-${serial}`;
    content = [
      `Content-Type: multipart/mixed; boundary="${boundary}"`,
      '',
      `--${boundary}`,
      content,
      ...files.flatMap((attachment) => [`--${boundary}`, attachmentPart(attachment)]),
      `--${boundary}--`,
      '',
    ].join('\r\n');
  }
  return `${headers.join('\r\n')}\r\n${content}`;
}

/** The messages of the sample mbox, in file order. */
export const MBOX_MESSAGES: SampleMessage[] = [
  FIGURES_MESSAGE,
  LUNCH_MESSAGE,
  CONTRACT_MESSAGE,
  { ...LUNCH_MESSAGE, subject: 'Re: Lunch on Friday', from: ada, to: [jan], sent: '2024-03-20T10:02:00', labels: 'Sent,Opened' },
  ...invoices(3, 'Archived,Opened,Work/Invoices'),
];

/** The sample mail, or other messages, as the .mbox file of a Google Takeout download, with its Gmail label headers. */
export function sampleMbox(messages: readonly SampleMessage[] = MBOX_MESSAGES): string {
  return messages.map((message, serial) => {
    const date = new Date(`${message.sent}Z`);
    const stamp = `${DAYS[date.getUTCDay()]} ${MONTHS[date.getUTCMonth()]} ${String(date.getUTCDate()).padStart(2, '0')} ${message.sent.slice(11)} +0000 ${date.getUTCFullYear()}`;
    const eml = emlOf(message, serial);
    return `From 17${String(serial).padStart(17, '0')}@xxx ${stamp}\r\nX-GM-THRID: 17${String(serial).padStart(17, '0')}\r\nX-Gmail-Labels: ${message.labels}\r\n${eml}\r\n`;
  }).join('');
}

/** Three of the messages as .eml files. */
export function sampleEmls(): { name: string; text: string }[] {
  return [
    { name: 'figures.eml', text: emlOf(FIGURES_MESSAGE, 0) },
    { name: 'lunch.eml', text: emlOf(LUNCH_MESSAGE, 1) },
    { name: 'contract.eml', text: emlOf(CONTRACT_MESSAGE, 2) },
  ];
}
