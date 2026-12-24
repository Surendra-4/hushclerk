import { forEachLine } from './lines';

const DASH = 0x2d;
const SPACE = 0x20;
const TAB = 0x09;
const COLON = 0x3a;
const UPPER_C = 0x43;
const LOWER_C = 0x63;

const latin1 = new TextDecoder('latin1');

interface OpenMultipart {
  boundary: string;
  /** RFC 2046 5.1.5: the parts of a multipart/digest are messages unless they say otherwise. */
  digest: boolean;
}

/**
 * Counts the attachments of a message from its MIME structure alone, one line at a time, so a
 * whole mailbox can be counted while it is indexed, without decoding a single part.
 *
 * The count is the one the full parse arrives at for well-formed mail, because the rules are the
 * same: a part is an attachment unless it is a multipart or a text/plain or text/html part that
 * is not marked as an attachment; an attached message counts once, whatever it contains; the
 * outermost open boundary a line matches wins; a header block ends at an empty line or at a line
 * that is neither a field nor a fold.
 */
export class MimeOutline {
  private readonly open: OpenMultipart[] = [];
  private inHeaders = true;
  private rootOpen = true;
  private parentIsDigest = false;
  private contentType: string | null = null;
  private disposition: string | null = null;
  /** The header a folded line continues, when it is one of the two that matter. */
  private folding: 'contentType' | 'disposition' | null = null;
  private attachments = 0;

  /** False while only lines that start with `--` can change anything, so a caller may skip the rest. */
  get needsEveryLine(): boolean {
    return this.inHeaders;
  }

  /** True until the message's own header block has ended. */
  get inMessageHeaders(): boolean {
    return this.rootOpen;
  }

  /** Takes the next line of the message, without its line break. */
  line(bytes: Uint8Array, start: number, end: number): void {
    if (this.atBoundary(bytes, start, end) || !this.inHeaders) return;
    if (start === end) {
      this.endHeaders();
      return;
    }

    const first = bytes[start];
    if (first === SPACE || first === TAB) {
      const fold = latin1.decode(bytes.subarray(start, end));
      if (this.folding === 'contentType') this.contentType = (this.contentType ?? '') + fold;
      else if (this.folding === 'disposition') this.disposition = (this.disposition ?? '') + fold;
      return;
    }

    this.folding = null;
    const colon = fieldNameEnd(bytes, start, end);
    if (colon < 0) {
      // An mbox "From " line among the headers is read over, as every mail parser does.
      if (latin1.decode(bytes.subarray(start, start + 5)) === 'From ') return;
      // Anything else is the first line of the body. The part's own boundary is known only now.
      this.endHeaders();
      this.atBoundary(bytes, start, end);
      return;
    }

    // Both headers that matter start with "Content-"; most header lines do not, and need no decoding.
    if (first !== UPPER_C && first !== LOWER_C) return;
    // A name with a blank before the colon names a different field ("Content-Type :" is not Content-Type).
    const name = latin1.decode(bytes.subarray(start, colon)).toLowerCase();
    // Of a repeated header the first counts.
    if (name === 'content-type' && this.contentType === null) {
      this.contentType = latin1.decode(bytes.subarray(colon + 1, end));
      this.folding = 'contentType';
    } else if (name === 'content-disposition' && this.disposition === null) {
      this.disposition = latin1.decode(bytes.subarray(colon + 1, end));
      this.folding = 'disposition';
    }
  }

  /** Ends the message and returns its attachment count. The outline is then ready for the next message. */
  finish(): number {
    if (this.inHeaders) this.endHeaders();
    const count = this.attachments;
    this.open.length = 0;
    this.inHeaders = true;
    this.rootOpen = true;
    this.parentIsDigest = false;
    this.attachments = 0;
    return count;
  }

  private endHeaders(): void {
    const contentType = this.contentType ?? (this.parentIsDigest ? 'message/rfc822' : 'text/plain');
    const sections = splitOutsideQuotes(contentType);
    const type = mainValue(sections);
    // The disposition is a token: it ends at the first blank.
    const disposition = mainValue(splitOutsideQuotes(this.disposition ?? '')).split(/[ \t]/, 1)[0];
    this.inHeaders = false;
    this.rootOpen = false;
    this.contentType = null;
    this.disposition = null;
    this.folding = null;

    const isMultipart = type.startsWith('multipart/');
    const boundary = isMultipart ? boundaryOf(sections) : '';
    if (boundary !== '') {
      this.open.push({ boundary, digest: type === 'multipart/digest' });
      return;
    }
    // A multipart that names no usable boundary has no parts to find; it reads as plain text.
    const isText = isMultipart || type === 'text/plain' || type === 'text/html';
    if (!isText || disposition === 'attachment') this.attachments++;
  }

  /** Handles the line if it delimits or closes an open multipart; false when it does neither. */
  private atBoundary(bytes: Uint8Array, start: number, end: number): boolean {
    if (this.open.length === 0 || end - start <= 2 || bytes[start] !== DASH || bytes[start + 1] !== DASH) {
      return false;
    }
    while (end > start + 2 && (bytes[end - 1] === SPACE || bytes[end - 1] === TAB)) end--;

    const text = latin1.decode(bytes.subarray(start + 2, end));
    const delimiter = this.open.findIndex((part) => part.boundary === text);
    const closed = text.endsWith('--') ? text.slice(0, -2) : null;
    const terminator = closed === null ? -1 : this.open.findIndex((part) => part.boundary === closed);
    if (delimiter < 0 && terminator < 0) return false;

    if (this.inHeaders) this.endHeaders();
    // A line that both delimits one multipart and closes another belongs to the outer of the two.
    if (terminator >= 0 && (delimiter < 0 || terminator < delimiter)) {
      this.open.length = terminator;
    } else {
      this.open.length = delimiter + 1;
      this.parentIsDigest = this.open[delimiter]?.digest === true;
      this.inHeaders = true;
    }
    return true;
  }
}

/**
 * Index of the colon that ends a header field's name, or -1 when the line does not start a
 * field. A name is printable ASCII without a colon (RFC 5322 3.6.8); the obsolete syntax lets
 * blanks follow it.
 */
function fieldNameEnd(bytes: Uint8Array, start: number, end: number): number {
  let at = start;
  while (at < end) {
    const byte = bytes[at];
    if (byte < 0x21 || byte > 0x7e || byte === COLON) break;
    at++;
  }
  while (at < end && (bytes[at] === SPACE || bytes[at] === TAB)) at++;
  return at < end && bytes[at] === COLON ? at : -1;
}

/** Splits a structured header value at the semicolons that are not inside a quoted string. */
function splitOutsideQuotes(value: string): string[] {
  const sections: string[] = [];
  let sectionStart = 0;
  let quoted = false;
  for (let at = 0; at < value.length; at++) {
    const char = value[at];
    if (quoted && char === '\\') at++;
    else if (char === '"') quoted = !quoted;
    else if (char === ';' && !quoted) {
      sections.push(value.slice(sectionStart, at));
      sectionStart = at + 1;
    }
  }
  sections.push(value.slice(sectionStart));
  return sections;
}

/** The value in front of the parameters, lowercased: the media type or the disposition. */
function mainValue(sections: string[]): string {
  return unquote(sections[0] ?? '').toLowerCase();
}

/** The boundary parameter. Of several the first counts; one that is not ASCII can match no line (RFC 2046 5.1.1). */
function boundaryOf(sections: string[]): string {
  for (const section of sections.slice(1)) {
    const equals = section.indexOf('=');
    if (equals < 0 || section.slice(0, equals).trim().toLowerCase() !== 'boundary') continue;
    const boundary = unquote(section.slice(equals + 1)).trimEnd();
    return /^[\x00-\x7f]*$/.test(boundary) ? boundary : '';
  }
  return '';
}

/** A value without its quotes and escapes. Blanks around an unquoted value are padding. */
function unquote(raw: string): string {
  let value = '';
  let pendingBlanks = '';
  let quoted = false;
  for (let at = 0; at < raw.length; at++) {
    const char = raw.charAt(at);
    if (quoted && char === '\\') {
      at++;
      value += raw.charAt(at);
    } else if (char === '"') {
      // Nothing after a closed quoted string belongs to the value.
      if (quoted) return value;
      quoted = true;
      value += pendingBlanks;
      pendingBlanks = '';
    } else if (!quoted && (char === ' ' || char === '\t')) {
      if (value !== '') pendingBlanks += char;
    } else {
      value += pendingBlanks + char;
      pendingBlanks = '';
    }
  }
  return value;
}

export interface MessageOutline {
  /** Length in bytes of the message's header block, without the empty line that ends it. */
  headerLength: number;
  attachmentCount: number;
}

/** Outlines one message held in a Blob of its own, reading it in slices. */
export async function outlineOf(message: Blob): Promise<MessageOutline> {
  const outline = new MimeOutline();
  let headerLength = message.size;
  await forEachLine(message, (bytes, start, end, offset) => {
    const inHeaders = outline.inMessageHeaders;
    if (outline.needsEveryLine || bytes[start] === DASH) outline.line(bytes, start, end);
    if (inHeaders && !outline.inMessageHeaders) headerLength = offset;
  });
  return { headerLength, attachmentCount: outline.finish() };
}
