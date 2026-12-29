// Written by scripts/pages.mjs from site/src/config/tools.ts and guides.ts: run it again after either changes.
// tests/pages.test.ts fails while this file says something else than they do.

export const TOOL_PAGES = [
  { path: "/batch-replace/", name: "Batch Replace" },
  { path: "/access-to-excel/", name: "Access to Excel" },
  { path: "/olm-converter/", name: "Mailbox Converter" },
  { path: "/mbox-viewer/", name: "MBOX Viewer" },
  { path: "/mbox-to-pdf/", name: "MBOX to PDF" },
  { path: "/msg-to-pdf/", name: "MSG to PDF" },
  { path: "/xer-viewer/", name: "Schedule Viewer" },
  { path: "/payslip-splitter/", name: "PayslipSplit" },
];

export const GUIDE_PAGES = [
  { path: "/compare-xer-files/", name: "Compare two .xer files" },
  { path: "/replace-from-excel-list/", name: "Replace from an Excel list" },
  { path: "/change-company-name/", name: "Change a company name" },
  { path: "/tally-payslip-password/", name: "Lock TallyPrime payslips" },
];
