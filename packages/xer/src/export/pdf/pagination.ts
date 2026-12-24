/** The rows of one page: the index of its first row and the index after its last. */
export interface PageRows {
  from: number;
  to: number;
}

/**
 * Splits `rowCount` rows over pages that hold `firstPageRows` rows on the first page, which also
 * carries the title block, and `otherPageRows` on every page after it.
 *
 * A heading (a WBS band) is not left as the last row of a page with its first row on the next:
 * the headings that would end a page move to the next one, unless the page holds nothing else.
 * A report without rows still has one page.
 */
export function paginate(
  rowCount: number,
  firstPageRows: number,
  otherPageRows: number,
  isHeading: (row: number) => boolean,
): PageRows[] {
  const pages: PageRows[] = [];
  let from = 0;
  do {
    const capacity = Math.max(1, pages.length === 0 ? firstPageRows : otherPageRows);
    let to = Math.min(from + capacity, rowCount);
    if (to < rowCount) {
      let kept = to;
      while (kept > from && isHeading(kept - 1)) kept--;
      if (kept > from) to = kept;
    }
    pages.push({ from, to });
    from = to;
  } while (from < rowCount);
  return pages;
}
