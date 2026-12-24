/** The id of a Content-ID header (`<id>`) as a `cid:` link names it: without the angle brackets. Null when empty. */
export function cleanContentId(value: string): string | null {
  const id = value.trim().replace(/^<|>$/g, '').trim();
  return id === '' ? null : id;
}

/** The content ids an HTML body shows through `cid:` links. */
export function referencedContentIds(html: string): Set<string> {
  const ids = new Set<string>();
  for (const match of html.matchAll(/cid:([^"'\s<>)]+)/gi)) {
    const id = match[1];
    if (id === undefined) continue;
    ids.add(id);
    try {
      // Some writers percent-encode the id in the link ("%40" for "@").
      ids.add(decodeURIComponent(id));
    } catch {
      // Not a percent-encoding: the id as written is all there is.
    }
  }
  return ids;
}
