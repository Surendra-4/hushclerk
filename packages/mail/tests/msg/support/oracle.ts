import { expect } from 'vitest';
import type { MailAddress, Mailbox } from '../../../src/model';
import { openMsgFiles } from '../../../src/msg';
import { bytesOf, sha256 } from '../../mime/support/files';

/** One attachment as scripts/mime-msg-oracle.py recorded it from the Python package extract-msg. */
export interface OracleAttachment {
  /** DATA: a file. MSG: an attached message. SIGNED: a part of a clear-signed message. */
  kind: string | null;
  name: string | null;
  contentId: string | null;
  contentType: string | null;
  size: number | null;
  sha256: string | null;
  message: OracleMsg | null;
}

/** One message as extract-msg read it. */
export interface OracleMsg {
  /** Set, and nothing else, when extract-msg could not open the file. */
  error?: string;
  class: string | null;
  subject: string | null;
  /** `Name <address>`, a name, or an address. */
  sender: string | null;
  /** ISO 8601, UTC. Null for items that were never sent. */
  date: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  body: string | null;
  html: string | null;
  /** "generated" marks HTML that extract-msg made up from the plain text: there is none in the file. */
  htmlSource: 'property' | 'text property' | 'rtf' | 'generated' | null;
  recipients: { type: number | null; name: string | null; email: string | null; smtp: string | null }[];
  attachments: OracleAttachment[];
}

export interface OracleLimits {
  /**
   * The file's text is older than Unicode and in a code page other than Western European.
   * extract-msg reads such text as Latin-1; names, subject and body are stated by hand instead.
   */
  legacyText?: boolean;
  /**
   * A delegate sent the message for someone else. extract-msg reports the delegate as the sender;
   * the model's `from` is the author, as the From header of the message is.
   */
  sentOnBehalf?: boolean;
}

/** Text as the oracle has it, without the terminating nulls it keeps and with plain line feeds. */
function clean(text: string | null): string {
  return (text ?? '').replace(/\0/g, '').replace(/\r\n/g, '\n');
}

function isAddress(text: string): boolean {
  return /^[^\s/@][^\s@]*@[^\s@]+$/.test(text);
}

/** A name as Outlook stores it for someone it only has an address for: the address, often in quotes. */
function nameOf(stored: string | null, address: string): string {
  const name = clean(stored).trim().replace(/^(["'])(.*)\1$/, '$2');
  return name.toLowerCase() === address.toLowerCase() ? '' : name;
}

function expectAddress(
  actual: MailAddress | undefined,
  name: string | null,
  address: string | null,
  limits: OracleLimits,
): void {
  const known = clean(address).trim();
  // extract-msg hands back an Exchange X.500 name where it finds no Internet address; that is no address to compare.
  if (isAddress(known)) expect(actual?.address).toBe(known);
  if (!limits.legacyText) expect(actual?.name).toBe(nameOf(name, actual?.address ?? ''));
}

/** Checks a message, its attachments and the messages attached to it against what extract-msg read. */
export async function expectToMatchExtractMsg(
  mailbox: Mailbox,
  id: string,
  expected: OracleMsg,
  limits: OracleLimits = {},
): Promise<void> {
  const message = await mailbox.message(id);

  if (!limits.legacyText) {
    expect(message.subject).toBe(clean(expected.subject).replace(/\s+/g, ' ').trim());
    expect(message.text ?? '').toBe(clean(expected.body));
  }
  if (expected.date !== null) expect(message.date?.toISOString()).toBe(expected.date);
  if (expected.messageId !== null) expect(message.messageId).toBe(clean(expected.messageId).trim());
  if (expected.inReplyTo !== null) expect(message.inReplyTo).toBe(clean(expected.inReplyTo).trim());
  if (expected.htmlSource === 'property' || expected.htmlSource === 'rtf') {
    expect(clean(message.html)).toBe(clean(expected.html));
  }

  const sender = clean(expected.sender);
  const senderAddress = /<([^<>]+)>/.exec(sender)?.[1] ?? (isAddress(sender) ? sender : null);
  const senderName = isAddress(sender) ? '' : sender.replace(/<[^<>]*>/, '').trim();
  if (sender !== '' && !limits.sentOnBehalf) {
    expectAddress(message.from ?? undefined, senderName, senderAddress, limits);
  }

  // A message without a recipient table still names its recipients in its display fields; the
  // reader lists those names, extract-msg lists nothing.
  const lists = expected.recipients.length === 0 ? [] : ([[1, message.to], [2, message.cc], [3, message.bcc]] as const);
  for (const [type, list] of lists) {
    const wanted = expected.recipients.filter((recipient) => recipient.type === type);
    expect(list).toHaveLength(wanted.length);
    wanted.forEach((recipient, index) => {
      expectAddress(list[index], recipient.name, recipient.smtp ?? recipient.email, limits);
    });
  }

  expect(message.attachmentCount).toBe(expected.attachments.length);
  expect(message.attachments).toHaveLength(expected.attachments.length);
  const contents = await Promise.all(
    message.attachments.map(async (attachment) => bytesOf(await mailbox.attachment(id, attachment.id))),
  );

  if (expected.attachments.some((attachment) => attachment.kind === 'SIGNED')) {
    // The parts of a signed message: the oracle lists the signature first, the reader in message order.
    const read = message.attachments.map((attachment, index) => `${attachment.fileName} ${sha256(contents[index])}`);
    const wanted = expected.attachments.map((attachment) => `${attachment.name} ${attachment.sha256}`);
    expect(read.sort()).toEqual(wanted.sort());
    return;
  }

  for (const [index, attachment] of message.attachments.entries()) {
    const wanted = expected.attachments[index];
    if (wanted.kind === 'MSG') {
      expect(attachment).toMatchObject({ contentType: 'application/vnd.ms-outlook', size: null, inline: false });
      expect(attachment.fileName).toMatch(/\.msg$/);
      if (wanted.message === null || wanted.message.error !== undefined) continue;
      const attached = await openMsgFiles([{ name: attachment.fileName, blob: new Blob([contents[index]]) }]);
      await expectToMatchExtractMsg(attached, '0', wanted.message, limits);
      continue;
    }
    if (wanted.name !== null && !limits.legacyText) expect(attachment.fileName).toBe(clean(wanted.name).trim());
    if (wanted.contentType !== null) {
      expect(attachment.contentType).toBe(clean(wanted.contentType).trim().toLowerCase());
    }
    expect(attachment.contentId).toBe(wanted.contentId === null ? null : clean(wanted.contentId).replace(/^<|>$/g, ''));
    expect(attachment.size).toBe(wanted.size);
    expect(contents[index].length).toBe(wanted.size);
    expect(sha256(contents[index])).toBe(wanted.sha256);
  }
}
