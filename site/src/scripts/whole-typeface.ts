/** How long the page may stay busy before the rest of the typeface is fetched anyway, in milliseconds. */
const WAIT_AT_MOST = 2000;

/**
 * Fetches the parts of the site's typeface that the page has not needed yet. The typeface comes
 * in parts by script, and a browser fetches one only when a character first calls for it. A file
 * can hold names in Greek or Cyrillic, and by the time a tool shows one the visitor may have gone
 * offline to check that nothing is uploaded: so the parts are fetched now, once the page has
 * nothing more pressing to do, and the browser keeps them.
 */
function fetchParts(): void {
  for (const face of document.fonts) {
    // A part that cannot be fetched leaves its characters to the system's own font.
    if (face.status === 'unloaded') void face.load().catch(() => {});
  }
}

if ('requestIdleCallback' in window) requestIdleCallback(fetchParts, { timeout: WAIT_AT_MOST });
else setTimeout(fetchParts, WAIT_AT_MOST);
