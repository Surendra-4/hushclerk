/** The part of a pdf.js text item that reading a page needs. */
export interface TextRun {
  str: string;
  hasEOL: boolean;
  /** Text matrix [a, b, c, d, e, f]: (e, f) is where the run starts, (a, b) the direction it is written in. */
  transform: number[];
  /** Length of the run along its direction. */
  width: number;
  /** Font size as it lands on the page. */
  height: number;
}

/**
 * pdf.js starts a new run without a space or a line end in between when the text jumps back
 * along the line by more than this share of the font size (NEGATIVE_SPACE_FACTOR in its
 * getTextContent).
 */
const BACKWARD_JUMP = 0.2;
const SPACE = /\s/;

/**
 * Joins the text runs of a page into one string in which things drawn apart stay apart.
 *
 * pdf.js already puts a space or a line end between runs that follow each other with a gap. It
 * does not when a run starts behind the end of the one before on the same line, which is how a
 * right-aligned amount followed by the next row's label, or columns drawn right to left, reach
 * us: "45,000.00" then "EMP001". Glued together they would hide the ID inside a longer token, so
 * that case gets a space here.
 */
export function joinTextRuns(items: Iterable<TextRun | { type: string }>): string {
  let text = '';
  let previous: TextRun | undefined;
  for (const item of items) {
    if (!('str' in item)) continue;
    if (item.str !== '') {
      const touching = !SPACE.test(text.slice(-1)) && !SPACE.test(item.str.charAt(0));
      if (previous !== undefined && touching && jumpsBack(previous, item)) text += ' ';
      text += item.str;
      previous = item;
    }
    if (item.hasEOL) text += '\n';
  }
  return text;
}

function jumpsBack(previous: TextRun, next: TextRun): boolean {
  const [a, b, , , x, y] = previous.transform;
  const scale = Math.hypot(a, b);
  if (scale === 0) return false;
  const endX = x + (previous.width * a) / scale;
  const endY = y + (previous.width * b) / scale;
  const along = ((next.transform[4] - endX) * a + (next.transform[5] - endY) * b) / scale;
  return along < -BACKWARD_JUMP * previous.height;
}
