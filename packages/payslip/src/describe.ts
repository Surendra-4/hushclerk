const LISTED_AT_MOST = 5;

/**
 * Page numbers as a person counts them, with runs folded: "3", "3–5", "1, 4–6, 9". `pages` are
 * zero-based and ascending.
 */
export function pageNumbers(pages: readonly number[]): string {
  const runs: string[] = [];
  for (let index = 0; index < pages.length; index++) {
    const first = pages[index];
    let last = first;
    while (pages[index + 1] === last + 1) last = pages[++index];
    runs.push(first === last ? String(first + 1) : `${first + 1}–${last + 1}`);
  }
  return runs.join(', ');
}

/** "Page 3" or "Pages 3–5, 9", to start a sentence about those pages. */
export function pagesSubject(pages: readonly number[]): string {
  return `${pages.length === 1 ? 'Page' : 'Pages'} ${pageNumbers(pages)}`;
}

/** "A", "A and B", "A, B and C"; a long list is cut short: "A, B, C, D, E and 7 more". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names.join('');
  const shown = names.length > LISTED_AT_MOST ? names.slice(0, LISTED_AT_MOST) : names.slice(0, -1);
  const rest = names.length > LISTED_AT_MOST ? `${names.length - LISTED_AT_MOST} more` : names[names.length - 1];
  return `${shown.join(', ')} and ${rest}`;
}
