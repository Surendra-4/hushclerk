/** Names under which the frame's document holds what the page has to act on, and a browser must not. */

/**
 * A link's address, in place of an href. A link in the frame leads nowhere by itself: the page
 * answers for it (see frame-links.ts).
 */
export const LINK_ADDRESS_ATTRIBUTE = 'data-href';

/** An element's cleaned style, until the page applies it. */
export const STYLE_ATTRIBUTE = 'data-style';
