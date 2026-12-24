import { forEachLine } from '../mime/lines';

const GREATER_THAN = 0x3e;
const FROM_ = [0x46, 0x72, 0x6f, 0x6d, 0x20];

/** Whether `bytes[at..end)` begins with "From ". */
export function startsWithFrom(bytes: Uint8Array, at: number, end: number): boolean {
  return end - at >= FROM_.length && FROM_.every((byte, index) => bytes[at + index] === byte);
}

/**
 * Whether a line is a body line that an mbox writer quoted: "From " behind one or more ">".
 * Writers put a ">" in front of every such line so that it cannot be taken for a separator
 * (the mboxrd convention), and a reader takes one ">" off again.
 */
export function isQuotedFromLine(bytes: Uint8Array, start: number, end: number): boolean {
  let at = start;
  while (at < end && bytes[at] === GREATER_THAN) at++;
  return at > start && startsWithFrom(bytes, at, end);
}

/**
 * A message's original bytes: the range of the file it occupies with the ">" taken off each
 * quoted "From " line. The result is made of slices of `file`, so nothing is copied.
 */
export async function unquotedMessage(file: Blob, start: number, end: number): Promise<Blob> {
  const parts: Blob[] = [];
  let kept = start;
  await forEachLine(file.slice(start, end), (bytes, lineStart, lineEnd, offset) => {
    if (!isQuotedFromLine(bytes, lineStart, lineEnd)) return;
    parts.push(file.slice(kept, start + offset));
    kept = start + offset + 1;
  });
  parts.push(file.slice(kept, end));
  return new Blob(parts, { type: 'message/rfc822' });
}
