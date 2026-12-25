/**
 * The day each page was last changed. The page says it at its foot, and the sitemap tells search
 * engines, which go by it only as long as it is true.
 *
 * To change an entry, change the page and run the tests: updated.test.ts prints the line that goes
 * here. The seal is a hash of the date and of the words on the page, both its own and those it takes
 * from elsewhere, such as the starting price: so neither can change without the other. The header and
 * the footer do not count. They are the same on every page, and an edit to them would move every date
 * at once. Nor do the words inside a tool, which are its interface.
 *
 * Settings change the pages too, and no seal can tell. When plans go on sale, or the site is first
 * built with a key to check licences by, the tool pages and the pricing page change: put that day's
 * date on them by hand, run the tests, and take the new seals from what they print.
 *
 * astro.config.ts reads this module too, before there is a site: it can import nothing.
 */
interface PageDate {
  readonly path: string;
  /** YYYY-MM-DD */
  readonly date: string;
  readonly seal: string;
}

export const updated: readonly PageDate[] = [
  { path: '/', date: '2026-12-25', seal: '542afdfeb6f2' },
  { path: '/batch-replace/', date: '2026-12-25', seal: '1c931a43e63c' },
  { path: '/access-to-excel/', date: '2026-12-25', seal: 'bd7cfa414721' },
  { path: '/olm-converter/', date: '2026-12-25', seal: '94552bbc5100' },
  { path: '/mbox-viewer/', date: '2026-12-25', seal: 'e53751b63e58' },
  { path: '/msg-to-pdf/', date: '2026-12-25', seal: 'dee934533cca' },
  { path: '/xer-viewer/', date: '2026-12-25', seal: '0fc0fbc0c94e' },
  { path: '/payslip-splitter/', date: '2026-12-25', seal: '6169d631b5f9' },
  { path: '/pricing/', date: '2026-12-25', seal: 'bfb235f48ede' },
  { path: '/privacy/', date: '2026-12-25', seal: '00a0046907a6' },
];

/** The day the page at `path` was last changed. Throws while the site is built if the page has no entry. */
export function updatedOn(path: string): string {
  const entry = updated.find((page) => page.path === path);
  if (entry === undefined) throw new Error(`src/content/updated.ts has no entry for ${path}`);
  return entry.date;
}
