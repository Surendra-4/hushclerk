import type { ProductId } from '@odt/license';

/** A page that shows how one of the tools does a single job, and leads into the tool. */
export interface Guide {
  /** Route, with leading and trailing slash. */
  readonly path: string;
  /** What a link to the guide says. */
  readonly linkText: string;
  /** What the link on the page of its tool says. There the name of the job alone would read as a button that does it. */
  readonly howTo: string;
  /** The tool that does the job, which also gives the page its colour. */
  readonly tool: ProductId;
}

/** Every guide, in the order the site lists them. */
export const guides: readonly Guide[] = [
  { path: '/compare-xer-files/', linkText: 'Compare two .xer files', howTo: 'How to compare two .xer files', tool: 'xer' },
  { path: '/replace-from-excel-list/', linkText: 'Replace from an Excel list', howTo: 'How to use an Excel list', tool: 'replace' },
  { path: '/change-company-name/', linkText: 'Change a company name', howTo: 'How to change a company name', tool: 'replace' },
  { path: '/tally-payslip-password/', linkText: 'Lock TallyPrime payslips', howTo: 'How to lock TallyPrime payslips', tool: 'payslip' },
];

/** The guide served at `path`. */
export function guideAt(path: string): Guide {
  const guide = guides.find((candidate) => candidate.path === path);
  if (guide === undefined) throw new Error(`No guide is configured at ${path}`);
  return guide;
}
