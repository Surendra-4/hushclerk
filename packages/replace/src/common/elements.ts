import type { NsScanner } from '@odt/xml';

/** The character data of an element that holds nothing but text. */
export interface LeafText {
  /** Half-open source range of the content, from the end of the start tag to the end tag. */
  start: number;
  end: number;
  /** The decoded text; '' for an element without content. */
  text: string;
}

/**
 * Reads the element whose start tag the scanner is on, through its end tag. Undefined when it
 * has child elements: its text is then not one stretch that could be written back whole.
 */
export function readLeaf(scanner: NsScanner): LeafText | undefined {
  const start = scanner.end;
  const depth = scanner.depth;
  let text = '';
  let plain = true;
  while (scanner.next()) {
    const kind = scanner.kind;
    if (kind === 'text' || kind === 'cdata') {
      if (plain) text += scanner.text();
    } else if (kind === 'open' || kind === 'empty') {
      plain = false;
    } else if (kind === 'close' && scanner.depth === depth) {
      return plain ? { start, end: scanner.start, text } : undefined;
    }
  }
  return undefined;
}

/** Advances a scanner inside the element at `depth`; false once it is on that element's end tag. */
export function nextInside(scanner: NsScanner, depth: number): boolean {
  return scanner.next() && !(scanner.kind === 'close' && scanner.depth === depth);
}

/** Moves a scanner that is on a start tag to the end tag that closes it. On an empty element it stays put. */
export function skipElement(scanner: NsScanner): void {
  if (scanner.kind !== 'open') return;
  const depth = scanner.depth;
  while (nextInside(scanner, depth));
}
