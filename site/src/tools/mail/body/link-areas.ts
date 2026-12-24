/**
 * Where the links of a message lie in its frame, for the page to put a button over each.
 *
 * Listening for a click inside the frame would be simpler, but does not work in Safari. The frame's
 * sandbox forbids script, and WebKit took that to cover a listener the page itself puts on the
 * frame's document: it was never called. That was corrected in WebKit in November 2026
 * (https://bugs.webkit.org/show_bug.cgi?id=98951), and the versions of Safari before it are in use.
 */
import { LINK_ADDRESS_ATTRIBUTE } from './urls';

/** One rectangle of a link, in pixels of the frame's document. A link broken over two lines has two. */
export interface LinkArea {
  address: string;
  /** What the link says. Null for every rectangle of a link after its first, so that it is said once. */
  label: string | null;
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The words of a link and of the pictures in it. */
function wordsOf(link: Element): string {
  const pictures = [...link.querySelectorAll('img')].map((picture) => picture.alt);
  return [link.textContent, ...pictures].join(' ').replace(/\s+/g, ' ').trim();
}

function holds(outer: DOMRect, inner: DOMRect): boolean {
  return (
    inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom
  );
}

/** Whether the link is what lies there to be clicked: not cut off, not hidden, not under something else. */
function isOnTop(link: Element, { left, top, width, height }: DOMRect): boolean {
  if (width === 0 || height === 0) return false;
  return link.contains(link.ownerDocument.elementFromPoint(left + width / 2, top + height / 2));
}

/** The rectangles of every link in `doc` that can be seen, in the order the links are written. */
export function linkAreas(doc: Document): LinkArea[] {
  const areas: LinkArea[] = [];
  for (const link of doc.querySelectorAll(`a[${LINK_ADDRESS_ATTRIBUTE}]`)) {
    const address = link.getAttribute(LINK_ADDRESS_ATTRIBUTE) ?? '';
    let last: DOMRect | null = null;
    // A picture or larger type inside a link reaches beyond the box of the link itself.
    for (const element of [link, ...link.querySelectorAll('*')]) {
      for (const box of element.getClientRects()) {
        if ((last !== null && holds(last, box)) || !isOnTop(link, box)) continue;
        areas.push({
          address,
          label: last === null ? wordsOf(link) || address : null,
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
        });
        last = box;
      }
    }
  }
  return areas;
}
