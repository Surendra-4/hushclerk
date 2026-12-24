/**
 * The links of a message, answered by the page around its frame. The frame can run no script and
 * its links have no href, so a link does nothing until the page takes the click.
 *
 * The page listens on the frame's document, and the links are links in the text for the mouse, the
 * keyboard and a screen reader alike. Safari needs another way. WebKit took the frame's sandbox to
 * cover a listener of the page too, and never called it. That was corrected in November 2026
 * (https://bugs.webkit.org/show_bug.cgi?id=98951), and the versions of Safari before it are in
 * use. In those the page lays covers over the links instead (see link-areas.ts).
 */
import { LINK_ADDRESS_ATTRIBUTE } from './attributes';

/** Finds the links of a message in its frame. */
export const LINKS = `a[${LINK_ADDRESS_ATTRIBUTE}]`;

/** Whether this browser calls a listener that the page has put on the document of a frame, once that is known. */
let heard: boolean | undefined;

/** Tries it on `doc`, the first time it is asked: Safari prints an error for every listener it does not call. */
function isHeard(doc: Document): boolean {
  if (heard === undefined) {
    heard = false;
    const listener = (): void => {
      heard = true;
    };
    doc.addEventListener('probe', listener);
    doc.dispatchEvent(new Event('probe'));
    doc.removeEventListener('probe', listener);
  }
  return heard;
}

/**
 * Has `follow` called with each link of `doc` that is clicked, or pressed with Enter. Returns false,
 * with the document as it was, in a browser that would never call it.
 */
export function listenForLinks(doc: Document, follow: (link: HTMLElement) => void): boolean {
  if (!isHeard(doc)) return false;
  for (const link of doc.querySelectorAll<HTMLElement>(LINKS)) {
    link.setAttribute('role', 'link');
    link.tabIndex = 0;
  }
  const answer = (event: Event): void => {
    // The frame has its own Element: a node of its document is not an instance of this page's.
    const link = (event.target as Element | null)?.closest<HTMLElement>(LINKS) ?? null;
    if (link !== null) follow(link);
  };
  // Selecting words of a link with the mouse ends in a click on it, which is not meant for the link.
  // Words that were selected before do not count: a click on a picture leaves them selected.
  const selected = (): string => doc.getSelection()?.toString() ?? '';
  let selectedBefore = '';
  doc.addEventListener('mousedown', () => {
    selectedBefore = selected();
  });
  doc.addEventListener('click', (event) => {
    const now = selected();
    // A screen reader presses a link without the mouse: such a click has no count.
    if (event.detail === 0 || now === '' || now === selectedBefore) answer(event);
  });
  doc.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.repeat) answer(event);
  });
  return true;
}
