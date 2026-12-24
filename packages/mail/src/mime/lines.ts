const SLICE_BYTES = 4 * 1024 * 1024;

const LF = 0x0a;
const CR = 0x0d;

/**
 * Called with one line: `bytes[start..end)` without its line break, and `offset`, where the line
 * starts in the source. `bytes` is only valid during the call.
 */
export type LineHandler = (bytes: Uint8Array, start: number, end: number, offset: number) => void;

/**
 * Feeds a Blob to `onLine` a line at a time, reading it in slices so that a file of any size
 * costs one slice of memory. Lines end in LF or CRLF. `onSlice` hears how far the reading has got.
 *
 * A line longer than a slice is delivered once, cut at the slice's end: nothing a mail reader
 * looks for (a separator, a header, a boundary) is that long, and the rest of such a line must
 * not be mistaken for the start of another.
 */
export async function forEachLine(
  source: Blob,
  onLine: LineHandler,
  onSlice?: (bytesRead: number) => void,
): Promise<void> {
  let offset = 0;
  let insideLongLine = false;

  while (offset < source.size) {
    const bytes = new Uint8Array(await source.slice(offset, offset + SLICE_BYTES).arrayBuffer());
    // Stopping quietly here would pass off the part that was read as the whole file.
    if (bytes.length === 0) throw new Error('The file ended before the size it reported.');
    const isLastSlice = offset + bytes.length >= source.size;
    let position = 0;

    if (insideLongLine) {
      const lineBreak = bytes.indexOf(LF);
      position = lineBreak < 0 ? bytes.length : lineBreak + 1;
      insideLongLine = lineBreak < 0;
    }

    while (position < bytes.length) {
      let lineBreak = bytes.indexOf(LF, position);
      if (lineBreak < 0) {
        // The line continues in the next slice: read it again from its start, unless it fills this slice.
        if (!isLastSlice && position > 0) break;
        lineBreak = bytes.length;
        insideLongLine = !isLastSlice;
      }
      let end = lineBreak;
      while (end > position && bytes[end - 1] === CR) end--;
      onLine(bytes, position, end, offset + position);
      position = lineBreak + 1;
    }

    offset += Math.min(position, bytes.length);
    onSlice?.(offset);
  }
}
