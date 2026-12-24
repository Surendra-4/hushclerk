/** Replaces the source range [start, end) with `text`; an insertion when the range is empty. */
export interface SourceEdit {
  start: number;
  end: number;
  text: string;
}

/**
 * Applies edits to a part's source. They may come in any order but must not overlap: two edits of
 * the same range mean two scopes claimed the same text, and writing either could damage the part.
 */
export function applyEdits(src: string, edits: readonly SourceEdit[]): string {
  const ordered = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: string[] = [];
  let cursor = 0;
  for (const edit of ordered) {
    // Written so that an offset that is not a number fails too.
    if (!(edit.start >= cursor && edit.end >= edit.start && edit.end <= src.length)) {
      throw new Error(`Edits of the source collide at offset ${edit.start}.`);
    }
    out.push(src.slice(cursor, edit.start), edit.text);
    cursor = edit.end;
  }
  out.push(src.slice(cursor));
  return out.join('');
}
