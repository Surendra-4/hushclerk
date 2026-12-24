import type { OpenProgress } from '../model';
import { forEachLine } from '../mime/lines';
import { MimeOutline } from '../mime/outline';
import { MboxError } from './error';
import { isQuotedFromLine, startsWithFrom } from './from-quoting';
import { parseGmailLabels } from './labels';

const SPACE = 0x20;
const TAB = 0x09;
const DASH = 0x2d;
const GREATER_THAN = 0x3e;
const UPPER_F = 0x46;

const LABELS_HEADER = 'x-gmail-labels:';

const latin1 = new TextDecoder('latin1');

/**
 * Where every message of an mbox file is, and what a list needs to know about it without reading
 * it again. About 30 bytes a message, in typed arrays, so a mailbox of millions stays small.
 */
export interface MboxIndex {
  count: number;
  /** Offset of each message's first byte: the line after its "From " separator. */
  starts: Float64Array;
  /** Offset just past each message's last byte. */
  ends: Float64Array;
  /** Length of each message's header block. */
  headerLengths: Uint32Array;
  attachmentCounts: Uint16Array;
  /** 1 where a message has quoted "From " lines to restore. */
  quoted: Uint8Array;
  /** For each message, the entry of `labelSets` that holds its labels. */
  labelSetOf: Uint32Array;
  /** The distinct combinations of labels in the mailbox. The first is the empty one. */
  labelSets: string[][];
}

/** Reads the whole file once, in slices, and records where its messages are. Rejects with MboxError. */
export async function scanMbox(file: Blob, onProgress?: (progress: OpenProgress) => void): Promise<MboxIndex> {
  if (file.size === 0) throw new MboxError('empty', 'The file is empty.');
  const scan = new MboxScan();
  await forEachLine(
    file,
    (bytes, start, end, offset) => scan.line(bytes, start, end, offset),
    (done) => onProgress?.({ done, total: file.size }),
  );
  return scan.finish(file.size);
}

class MboxScan {
  private readonly outline = new MimeOutline();
  private readonly index = new IndexBuilder();
  private readonly labelSets = new LabelSets();
  private inMessage = false;
  /** The separator was the last line seen: the message starts with the next one. */
  private awaitingStart = false;
  private start = 0;
  private headerLength = -1;
  private quoted = false;
  private labels: string | null = null;
  private inLabels = false;
  private previousBlank = false;
  private previousOffset = 0;

  line(bytes: Uint8Array, start: number, end: number, offset: number): void {
    // A byte-order mark in front of the first separator.
    if (offset === 0 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) start += 3;
    const first = bytes[start];

    if (first === UPPER_F && startsWithFrom(bytes, start, end) && this.separates(bytes, start, end)) {
      // The empty line in front of a separator belongs to the format, not to the message before it.
      this.close(this.previousBlank ? this.previousOffset : offset);
      this.inMessage = true;
      this.awaitingStart = true;
      this.previousBlank = false;
      return;
    }
    if (!this.inMessage) {
      if (start === end) return;
      throw new MboxError('not-mbox', 'The file does not start with an mbox "From " line.');
    }
    if (this.awaitingStart) {
      this.start = offset;
      this.awaitingStart = false;
    }

    const inHeaders = this.outline.inMessageHeaders;
    if (inHeaders) this.collectLabels(bytes, start, end);
    if (this.outline.needsEveryLine || first === DASH) this.outline.line(bytes, start, end);
    if (inHeaders && !this.outline.inMessageHeaders) this.headerLength = offset - this.start;
    if (first === GREATER_THAN && isQuotedFromLine(bytes, start, end)) this.quoted = true;

    this.previousBlank = start === end;
    this.previousOffset = offset;
  }

  finish(fileSize: number): MboxIndex {
    this.close(this.previousBlank ? this.previousOffset : fileSize);
    if (!this.inMessage) throw new MboxError('empty', 'The file has no messages.');
    return { ...this.index.finish(), labelSets: this.labelSets.sets };
  }

  /**
   * Whether a "From " line starts a message. It does at the top of the file and after an empty
   * line. Some writers leave the empty line out when a message did not end in a line break, so a
   * line that carries a clock time and a four-digit year, as every writer's separator does, counts
   * too. Body lines cannot look like that in a well-formed mailbox: they were quoted when written.
   */
  private separates(bytes: Uint8Array, start: number, end: number): boolean {
    if (!this.inMessage || this.previousBlank) return true;
    const line = latin1.decode(bytes.subarray(start, end));
    return /\d{1,2}:\d{2}/.test(line) && /\b(?:19|20)\d{2}\b/.test(line);
  }

  private collectLabels(bytes: Uint8Array, start: number, end: number): void {
    const first = bytes[start];
    if (first === SPACE || first === TAB) {
      if (this.inLabels) this.labels = (this.labels ?? '') + latin1.decode(bytes.subarray(start, end));
      return;
    }
    // Of a repeated header the first counts.
    this.inLabels = this.labels === null && isLabelsHeader(bytes, start, end);
    if (this.inLabels) this.labels = latin1.decode(bytes.subarray(start + LABELS_HEADER.length, end));
  }

  private close(end: number): void {
    if (!this.inMessage) return;
    const start = this.awaitingStart ? end : this.start;
    const stop = Math.max(start, end);
    const attachments = this.outline.finish();
    const headerLength = this.headerLength < 0 ? stop - start : this.headerLength;
    this.index.add(start, stop, headerLength, attachments, this.quoted, this.labelSets.of(this.labels));
    this.headerLength = -1;
    this.quoted = false;
    this.labels = null;
    this.inLabels = false;
  }
}

function isLabelsHeader(bytes: Uint8Array, start: number, end: number): boolean {
  if (end - start < LABELS_HEADER.length) return false;
  for (let index = 0; index < LABELS_HEADER.length; index++) {
    const byte = bytes[start + index];
    const folded = byte >= 0x41 && byte <= 0x5a ? byte + 0x20 : byte;
    if (folded !== LABELS_HEADER.charCodeAt(index)) return false;
  }
  return true;
}

/** Gives each distinct combination of labels a number, so a message's labels cost four bytes. */
class LabelSets {
  readonly sets: string[][] = [[]];
  private readonly byHeader = new Map<string, number>();
  private readonly byLabels = new Map<string, number>([['', 0]]);

  of(header: string | null): number {
    if (header === null) return 0;
    let set = this.byHeader.get(header);
    if (set === undefined) {
      const labels = parseGmailLabels(header);
      const key = labels.join(',');
      set = this.byLabels.get(key) ?? this.sets.push(labels) - 1;
      this.byLabels.set(key, set);
      this.byHeader.set(header, set);
    }
    return set;
  }
}

class IndexBuilder {
  private count = 0;
  private starts = new Float64Array(1024);
  private ends = new Float64Array(1024);
  private headerLengths = new Uint32Array(1024);
  private attachmentCounts = new Uint16Array(1024);
  private quoted = new Uint8Array(1024);
  private labelSetOf = new Uint32Array(1024);

  add(start: number, end: number, headerLength: number, attachments: number, quoted: boolean, labelSet: number): void {
    if (this.count === this.starts.length) this.grow();
    this.starts[this.count] = start;
    this.ends[this.count] = end;
    // Typed arrays wrap values that do not fit, which would turn a huge count into a small one.
    this.headerLengths[this.count] = Math.min(headerLength, 0xffffffff);
    this.attachmentCounts[this.count] = Math.min(attachments, 0xffff);
    this.quoted[this.count] = quoted ? 1 : 0;
    this.labelSetOf[this.count] = labelSet;
    this.count++;
  }

  finish(): Omit<MboxIndex, 'labelSets'> {
    return {
      count: this.count,
      starts: this.starts.slice(0, this.count),
      ends: this.ends.slice(0, this.count),
      headerLengths: this.headerLengths.slice(0, this.count),
      attachmentCounts: this.attachmentCounts.slice(0, this.count),
      quoted: this.quoted.slice(0, this.count),
      labelSetOf: this.labelSetOf.slice(0, this.count),
    };
  }

  private grow(): void {
    const capacity = this.count * 2;
    this.starts = grown(this.starts, new Float64Array(capacity));
    this.ends = grown(this.ends, new Float64Array(capacity));
    this.headerLengths = grown(this.headerLengths, new Uint32Array(capacity));
    this.attachmentCounts = grown(this.attachmentCounts, new Uint16Array(capacity));
    this.quoted = grown(this.quoted, new Uint8Array(capacity));
    this.labelSetOf = grown(this.labelSetOf, new Uint32Array(capacity));
  }
}

function grown<T extends { set(source: T): void }>(from: T, into: T): T {
  into.set(from);
  return into;
}
