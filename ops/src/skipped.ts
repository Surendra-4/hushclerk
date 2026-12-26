/** What a test may need that a fresh copy of the repository on a plain machine does not have. */
export const needs = {
  readers: 'other programs that judge the files we write, and the Noto fonts: `ops/install-readers.sh` installs them',
  corpus: 'real files from the web that are not in the repository: the scripts in `packages/*/scripts` fetch them',
  chromium: 'a browser for the unit tests: `npx playwright install chromium`',
  transitions: 'a browser that fades from one state of a page into the next, which not all of them do',
} as const;
export type Need = keyof typeof needs;

/**
 * Every file with tests that skip themselves, and what they skip for. A skipped test looks much like
 * one that passed, so a run fails when it skips anything that this list does not account for.
 */
export const maySkip: Readonly<Record<string, readonly Need[]>> = {
  'packages/access/tests/corpus.test.ts': ['corpus'],
  'packages/mail/tests/export/eml.test.ts': ['readers'],
  'packages/mail/tests/export/export-mailbox.test.ts': ['readers'],
  'packages/mail/tests/export/index-sheet.test.ts': ['readers'],
  'packages/mail/tests/export/mbox.test.ts': ['readers'],
  'packages/mail/tests/export/pdf.test.ts': ['readers'],
  'packages/mail/tests/msg/corpus.test.ts': ['corpus'],
  'packages/mail/tests/olm/real-archives.test.ts': ['corpus'],
  'packages/payslip/tests/proof.test.ts': ['readers'],
  'packages/payslip/tests/protect.test.ts': ['readers'],
  'packages/payslip/tests/worker.test.ts': ['chromium'],
  'packages/pdf-protect/tests/interop.test.ts': ['readers'],
  'packages/pdf-protect/tests/structure.test.ts': ['readers'],
  'packages/replace/tests/common/oracles.test.ts': ['readers'],
  'packages/replace/tests/excel/oracles.test.ts': ['readers'],
  'packages/replace/tests/powerpoint/presentation.test.ts': ['readers'],
  'packages/replace/tests/word/paragraphs.test.ts': ['readers'],
  'packages/replace/tests/word/planner.test.ts': ['readers'],
  // One of its tests holds a workbook against the published schemas of ECMA-376, which are in the corpus.
  'packages/sheets/tests/write-xlsx-oracles.test.ts': ['readers', 'corpus'],
  'packages/xer/tests/corpus.test.ts': ['corpus'],
  'packages/xer/tests/export/export-pdf.test.ts': ['readers'],
  'packages/xer/tests/export/export-xlsx.test.ts': ['readers'],
  'packages/zip/tests/create.test.ts': ['readers'],
  'packages/zip/tests/office.test.ts': ['readers'],
  'packages/zip/tests/rewrite.test.ts': ['readers'],
  'site/e2e/mail.spec.ts': ['corpus'],
  'site/e2e/opening.spec.ts': ['transitions'],
  'site/e2e/payslip.spec.ts': ['readers'],
};

/** The results of a run: how many tests it had, and the file of each one it skipped. */
export interface Results {
  total: number;
  skipped: string[];
}

interface VitestReport {
  testResults: { name: string; assertionResults: { status: string }[] }[];
}
interface PlaywrightSuite {
  file: string;
  suites?: PlaywrightSuite[];
  specs?: { tests: { status: string }[] }[];
}
interface PlaywrightReport {
  config: { rootDir: string };
  suites: PlaywrightSuite[];
}

/** Reads the JSON report of Vitest or of Playwright. `root` is the folder of the repository on that machine. */
export function readResults(report: VitestReport | PlaywrightReport, root: string): Results {
  const relative = (path: string): string => (path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path);
  const tests: { file: string; skipped: boolean }[] = [];
  if ('testResults' in report) {
    for (const { name, assertionResults } of report.testResults) {
      for (const { status } of assertionResults) tests.push({ file: relative(name), skipped: ['skipped', 'pending', 'todo'].includes(status) });
    }
  } else {
    const walk = (suite: PlaywrightSuite): void => {
      const file = relative(`${report.config.rootDir}/${suite.file}`);
      for (const spec of suite.specs ?? []) for (const { status } of spec.tests) tests.push({ file, skipped: status === 'skipped' });
      suite.suites?.forEach(walk);
    };
    report.suites.forEach(walk);
  }
  return { total: tests.length, skipped: tests.filter(({ skipped }) => skipped).map(({ file }) => file) };
}

/** Says in Markdown what was skipped and why, and which of it nothing accounts for on a machine that has `present`. */
export function account({ total, skipped }: Results, present: ReadonlySet<Need>): { summary: string; problems: string[] } {
  const problems: string[] = [];
  const rows: string[] = [];
  const wanted = new Set<Need>();
  for (const [file, tests] of [...Map.groupBy(skipped, (name) => name)].toSorted(([a], [b]) => a.localeCompare(b))) {
    const missing = (maySkip[file] ?? []).filter((need) => !present.has(need));
    if (missing.length === 0) {
      const why = file in maySkip ? `though this machine has what they need (${maySkip[file].join(', ')})` : 'and ops/src/skipped.ts does not say why';
      problems.push(`${file} skipped ${tests.length} of its tests, ${why}`);
    }
    for (const need of missing) wanted.add(need);
    rows.push(`| ${file} | ${tests.length} | ${missing.join(', ') || '**not accounted for**'} |`);
  }
  if (rows.length === 0) return { summary: `None of the ${total} tests was skipped.`, problems };
  const summary = [
    `**${skipped.length} of ${total} tests were skipped.**`,
    '',
    '| File | Skipped | For want of |',
    '|---|---|---|',
    ...rows,
    '',
    ...[...wanted].map((need) => `- ${need}: ${needs[need]}`),
  ].join('\n');
  return { summary, problems };
}
