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
 * built with a key to check licences by, the tool pages and the pricing page change (the terms too, when
 * plans go on sale), and when it is first built to count page views, the privacy page does: put that
 * day's date on them by hand, run the tests, and take the new seals from what they print.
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
  { path: '/', date: '2026-12-27', seal: '330db58fae33' },
  { path: '/batch-replace/', date: '2026-12-26', seal: '8972a4d2dff6' },
  { path: '/access-to-excel/', date: '2026-12-26', seal: 'f4c3b97a85bf' },
  { path: '/olm-converter/', date: '2026-12-26', seal: 'dec28d938924' },
  { path: '/mbox-viewer/', date: '2026-12-26', seal: 'fded6b0949eb' },
  { path: '/mbox-to-pdf/', date: '2026-12-26', seal: '1c4498d78b51' },
  { path: '/msg-to-pdf/', date: '2026-12-26', seal: '83e3b4032467' },
  { path: '/xer-viewer/', date: '2026-12-26', seal: '4413620ba9d4' },
  { path: '/payslip-splitter/', date: '2026-12-27', seal: '2951b5a9bd7c' },
  { path: '/compare-xer-files/', date: '2026-12-27', seal: '738f98b2e80a' },
  { path: '/replace-from-excel-list/', date: '2026-12-27', seal: 'a827dd913e15' },
  { path: '/change-company-name/', date: '2026-12-27', seal: '3d5e9b1f188b' },
  { path: '/tally-payslip-password/', date: '2026-12-27', seal: '9dbb0c3aa060' },
  { path: '/pricing/', date: '2026-12-27', seal: 'bc3342044e1e' },
  { path: '/privacy/', date: '2026-12-27', seal: '89c30684e485' },
  { path: '/about/', date: '2026-12-27', seal: '986eaa6cd839' },
  { path: '/terms/', date: '2026-12-27', seal: 'aab2c71fdb9a' },
];

/** The day the page at `path` was last changed. Throws while the site is built if the page has no entry. */
export function updatedOn(path: string): string {
  const entry = updated.find((page) => page.path === path);
  if (entry === undefined) throw new Error(`src/content/updated.ts has no entry for ${path}`);
  return entry.date;
}
