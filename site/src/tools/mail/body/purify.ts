import DOMPurify from 'dompurify';
import { BODY_ELEMENTS, JUDGED_ATTRIBUTES, PLAIN_ATTRIBUTES, REMOVED_WITH_CONTENT } from './body-document';

export interface PurifiedHtml {
  /** The message as one document, with only the elements and attributes a body is made of. */
  html: string;
  /** The text of each style block, in order. They are handed over apart, as text, and never as markup. */
  styleSheets: string[];
}

/**
 * Cleans a message's HTML with DOMPurify, which parses it as the browser does and so sees through
 * broken and hostile markup that text matching cannot. It is told to keep the same elements and
 * attributes that `assembleBody` lets through; what it returns is given to `assembleBody`, which
 * checks every tag again.
 *
 * Returns null where DOMPurify has no DOM to work with. It would then hand the markup back
 * untouched, so there the message has to be shown some other way.
 */
export function purifyHtml(dirty: string): PurifiedHtml | null {
  if (!DOMPurify.isSupported) return null;
  // An instance of its own: the hook below must not stay behind on one that other code shares.
  const purifier = DOMPurify();
  const styleSheets: string[] = [];
  purifier.addHook('uponSanitizeElement', (node, data) => {
    // A style block is not on the list of elements, so it is removed; its text is what is wanted.
    if (data.tagName === 'style') styleSheets.push(node.textContent ?? '');
  });
  const html = purifier.sanitize(dirty, {
    // The whole document, so that style blocks in its head are seen and the body keeps its attributes.
    WHOLE_DOCUMENT: true,
    ALLOWED_TAGS: [...BODY_ELEMENTS, 'html', 'head', 'body'],
    ALLOWED_ATTR: [...PLAIN_ATTRIBUTES, ...JUDGED_ATTRIBUTES],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    FORBID_CONTENTS: [...REMOVED_WITH_CONTENT],
  });
  return { html, styleSheets };
}
