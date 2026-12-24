import type { MailAddress, Mailbox } from '../model';
import { emlOf } from './eml';
import { isValidDate } from './wall-clock';

const SCAN_CHUNK = 1024 * 1024;
/** How many loose parts a writer holds before it gathers them into one Blob. */
const GATHER_PARTS = 1024;
const LF = 0x0a;
const GREATER_THAN = 0x3e;
const FROM = [0x46, 0x72, 0x6f, 0x6d, 0x20];
/** Scanner state for a line that can no longer turn out to be a "From " line. */
const MID_LINE = -1;

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface Scan {
  /** Offsets of the lines that match /^>*From / and so need one more ">" in front. */
  quoteAt: number[];
  /** Length of an envelope line the source itself starts with; it is replaced by the one written here. */
  skip: number;
  endsWithLineBreak: boolean;
}

/** Finds what mboxrd has to change in a message, reading it a chunk at a time. */
async function scan(message: Blob): Promise<Scan> {
  const quoteAt: number[] = [];
  let skip = 0;
  let last = LF;
  let lineStart = 0;
  let matched = 0;
  let quoted = false;
  let inEnvelope = false;

  for (let base = 0; base < message.size; base += SCAN_CHUNK) {
    const bytes = new Uint8Array(await message.slice(base, base + SCAN_CHUNK).arrayBuffer());
    let i = 0;
    while (i < bytes.length) {
      if (matched === MID_LINE) {
        const lineFeed = bytes.indexOf(LF, i);
        if (lineFeed < 0) break;
        i = lineFeed + 1;
        lineStart = base + i;
        matched = 0;
        quoted = false;
        if (inEnvelope) {
          skip = lineStart;
          inEnvelope = false;
        }
      } else if (bytes[i] === FROM[matched]) {
        matched++;
        i++;
        if (matched === FROM.length) {
          if (lineStart === 0 && !quoted) inEnvelope = true;
          else quoteAt.push(lineStart);
          matched = MID_LINE;
        }
      } else if (bytes[i] === GREATER_THAN && matched === 0) {
        quoted = true;
        i++;
      } else {
        matched = MID_LINE;
      }
    }
    if (bytes.length > 0) last = bytes[bytes.length - 1];
  }
  if (inEnvelope) skip = message.size;
  return { quoteAt, skip, endsWithLineBreak: last === LF };
}

function envelopeSender(from: MailAddress | null): string {
  return from !== null && /^[\x21-\x7e]+$/.test(from.address) ? from.address : 'MAILER-DAEMON';
}

/** The date as C's asctime() writes it, in UTC: the form the "From " line has always used. */
function envelopeDate(date: Date | null): string {
  const when = isValidDate(date) ? date : new Date(0);
  const two = (value: number): string => String(value).padStart(2, '0');
  const day = String(when.getUTCDate()).padStart(2, ' ');
  const time = `${two(when.getUTCHours())}:${two(when.getUTCMinutes())}:${two(when.getUTCSeconds())}`;
  return `${DAYS[when.getUTCDay()]} ${MONTHS[when.getUTCMonth()]} ${day} ${time} ${when.getUTCFullYear()}`;
}

/**
 * Collects messages into one mbox file of the "mboxrd" kind: each message follows a "From " line
 * and is followed by an empty line, and every line of it that reads "From " after any number of
 * ">" gets one more ">", so a reader can undo that exactly. A message's bytes become part of the
 * result by reference, line ends and all; only the lines between messages and the added ">" are
 * new. Those lines end in LF, as mbox readers expect, whatever the messages use inside.
 */
export class MboxWriter {
  private parts: BlobPart[] = [];

  /** Appends a complete RFC 5322 message. Sender and date go into its "From " line. */
  async add(eml: Blob, from: MailAddress | null, date: Date | null): Promise<void> {
    const { quoteAt, skip, endsWithLineBreak } = await scan(eml);
    this.parts.push(`From ${envelopeSender(from)} ${envelopeDate(date)}\n`);
    let at = skip;
    for (const offset of quoteAt) {
      this.parts.push(eml.slice(at, offset), '>');
      at = offset;
    }
    this.parts.push(at === 0 ? eml : eml.slice(at), endsWithLineBreak ? '\n' : '\n\n');
    // A Blob made of the parts so far stands in for them, so script memory does not grow with every message.
    if (this.parts.length >= GATHER_PARTS) this.parts = [new Blob(this.parts)];
  }

  finish(): Blob {
    return new Blob(this.parts, { type: 'application/mbox' });
  }
}

/**
 * The given messages, in order, as one mbox file (mboxrd) that Thunderbird, Apple Mail and other
 * programs import. Messages whose mailbox keeps the original source go in as they are; the others
 * are built as for `messageToEml`. The result references the message data instead of copying it.
 */
export async function messagesToMbox(mailbox: Mailbox, messageIds: Iterable<string>): Promise<Blob> {
  const writer = new MboxWriter();
  for (const id of messageIds) {
    const message = await mailbox.message(id);
    const eml = await emlOf(mailbox, message, (attachment) => mailbox.attachment(id, attachment.id));
    await writer.add(eml, message.from, message.date);
  }
  return writer.finish();
}
