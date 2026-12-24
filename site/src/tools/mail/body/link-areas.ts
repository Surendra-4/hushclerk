/**
 * Where the links of a message lie in its frame, for a browser in which the page cannot listen
 * inside the frame (see frame-links.ts) and lays a cover over each link instead.
 */
import { LINK_ADDRESS_ATTRIBUTE } from './attributes';
import { LINKS } from './frame-links';

/** One rectangle of a link, in pixels of the frame's document. A link broken over two lines has two. */
export interface LinkArea {
  /** Tells it from every other, and stays the same when the links are measured again. */
  key: string;
  link: HTMLElement;
  address: string;
  /** What the link says. Null for every rectangle of a link after its first, so that it is said once. */
  label: string | null;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Its place in the pile of all areas, from 0 at the bottom. */
  layer: number;
}

/**
 * Shows the scrolling areas inside a message at their full height. A cover would stay where it is
 * while such an area scrolls under it, and a link further down in one would have no cover at all.
 */
export function openScrollAreas(doc: Document): void {
  const scrolling = [...doc.body.querySelectorAll<HTMLElement>('*')].filter((element) => {
    const style = doc.defaultView?.getComputedStyle(element);
    return /auto|scroll/.test(`${style?.overflowX} ${style?.overflowY}`);
  });
  for (const { style } of scrolling) {
    style.setProperty('overflow', 'visible', 'important');
    style.setProperty('height', 'auto', 'important');
    style.setProperty('max-height', 'none', 'important');
  }
}

/** The words of a link in the order they are read, with a picture's description in its place. */
function wordsOf(node: Node, view: Window): string {
  if (node.nodeType === Node.TEXT_NODE) return node.nodeValue ?? '';
  if (node.nodeType !== Node.ELEMENT_NODE) return '';
  const element = node as HTMLElement;
  const { display } = view.getComputedStyle(element);
  if (display === 'none') return '';
  if (element.tagName === 'BR') return ' ';
  if (element.tagName === 'IMG') return ` ${(element as HTMLImageElement).alt} `;
  const words = [...element.childNodes].map((child) => wordsOf(child, view)).join('');
  // What stands on a line of its own is not run together with its neighbours.
  return display === 'inline' ? words : ` ${words} `;
}

function holds(outer: DOMRect, inner: DOMRect): boolean {
  return (
    inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom
  );
}

/** Whether the link is what lies in the middle of `box`: not cut off, not hidden, not under something else. */
function isOnTop(link: Element, { left, top, width, height }: DOMRect): boolean {
  if (width === 0 || height === 0) return false;
  return link.contains(link.ownerDocument.elementFromPoint(left + width / 2, top + height / 2));
}

/** The rectangles of every link in `doc` that can be seen, in the order the links are written. */
export function linkAreas(doc: Document): LinkArea[] {
  const view = doc.defaultView;
  if (view === null) return [];
  const areas: LinkArea[] = [];
  for (const [number, link] of doc.querySelectorAll<HTMLElement>(LINKS).entries()) {
    const address = link.getAttribute(LINK_ADDRESS_ATTRIBUTE) ?? '';
    const kept: DOMRect[] = [];
    // A picture or larger type inside a link reaches beyond the box of the link itself.
    for (const element of [link, ...link.querySelectorAll('*')]) {
      for (const box of element.getClientRects()) {
        if (kept.some((other) => holds(other, box)) || !isOnTop(link, box)) continue;
        const key = `${number}.${kept.length}`;
        const label = kept.length === 0 ? wordsOf(link, view).replace(/\s+/g, ' ').trim() || address : null;
        const { left, top, width, height } = box;
        areas.push({ key, link, address, label, left, top, width, height, layer: 0 });
        kept.push(box);
      }
    }
  }
  // Where two overlap, the middle of each is in sight, so the smaller is the one that lies on the other.
  const pile = [...areas].sort((one, other) => other.width * other.height - one.width * one.height);
  for (const [layer, area] of pile.entries()) area.layer = layer;
  return areas;
}

/** The link that `frame` shows at a point of the page's window. */
export function linkAt(frame: HTMLIFrameElement, x: number, y: number): HTMLElement | null {
  const outer = frame.getBoundingClientRect();
  // The frame may be drawn smaller than it is laid out.
  const scale = outer.width / frame.offsetWidth;
  const found = frame.contentDocument?.elementFromPoint((x - outer.left) / scale, (y - outer.top) / scale);
  return found?.closest<HTMLElement>(LINKS) ?? null;
}
