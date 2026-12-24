/**
 * Every generated payroll, analysed, built and then checked with tools that share no code with
 * this package: poppler's pdfinfo, pdftotext and pdftoppm, and qpdf.
 *
 * By default the payrolls are the twelve-employee fixtures. For the full-size run,
 *
 *     PAYSLIP_PROOF_EMPLOYEES=300 npx vitest run packages/payslip/tests/proof.test.ts
 *
 * generates payrolls of that many employees under .tmp/ first (this needs the project's Python).
 */
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { analysePayslips, buildPayslips } from '../src/index';
import { FIXTURES, flagged, generatePayrolls, hasTool, loadPayroll, run, TMP, unpack } from './support';

const EMPLOYEES = Number(process.env.PAYSLIP_PROOF_EMPLOYEES ?? 12);
const TOOLS = ['pdfinfo', 'pdftotext', 'pdftoppm', 'qpdf'].every(hasTool);
const PAYROLLS = [
  'plain',
  'two-page',
  'table',
  'caps-surname-first',
  'numeric-ids',
  'padded-on-page',
  'padded-on-list',
  'same-number-twice',
  'cover',
  'landscape',
  'rotated',
  'initials',
  'shared-resources',
  'scanned',
  'problems',
];

/** Runs a shell loop over the PDFs of a folder; `$f` is the file. Returns what the loop printed. */
function eachPdf(dir: string, body: string): string {
  return run('sh', ['-c', `cd "$1" && for f in *.pdf; do ${body}; done`, 'sh', dir]);
}

/** Renders one page (counted from 1) to a PNG and returns its bytes. */
function render(pdf: string, page: number, out: string): Buffer {
  run('pdftoppm', ['-r', '40', '-f', String(page), '-l', String(page), '-singlefile', '-png', pdf, out]);
  return readFileSync(`${out}.png`);
}

describe.skipIf(!TOOLS)(`payrolls of ${EMPLOYEES} employees, checked with poppler and qpdf`, () => {
  const source = EMPLOYEES === 12 ? FIXTURES : generatePayrolls(EMPLOYEES);

  it.each(PAYROLLS)(
    '%s',
    async (name) => {
      const payroll = loadPayroll(name, source);
      const { pdf, list, printedIds } = payroll;

      const analysis = await analysePayslips({ pdf, list });
      expect(analysis.pages.map((page) => page.employee)).toEqual(payroll.pages);
      expect(flagged(analysis)).toEqual(payroll.problems);

      const built = await buildPayslips({
        pdf,
        list,
        assignment: analysis.pages.map((page) => page.employee),
        fileName: '{id}.pdf',
        period: '',
      });
      const { dir } = await unpack(built.zip, `proof-${EMPLOYEES}/${name}`);
      expect(built.files.map((file) => file.employee)).toEqual(
        [...new Set(payroll.pages.filter((employee) => employee !== null))].sort((a, b) => a - b),
      );
      if (built.files.length === 0) return;

      const pageCounts = new Map(
        eachPdf(dir, 'printf "%s\\t" "$f"; pdfinfo "$f" | sed -n "s/^Pages: *//p"')
          .trim()
          .split('\n')
          .map((line) => line.split('\t') as [string, string]),
      );
      expect(eachPdf(dir, 'qpdf --check "$f" >/dev/null 2>&1 || echo "$f"')).toBe('');
      eachPdf(dir, 'pdftotext -layout "$f" "$f.txt"');

      let written = 0;
      for (const file of built.files) {
        expect(pageCounts.get(file.fileName)).toBe(String(file.pages.length));
        // The file shows its own employee's ID, as the payroll prints it, and nobody else's.
        const words = new Set(readFileSync(path.join(dir, `${file.fileName}.txt`), 'utf8').split(/\s+/));
        expect(printedIds.filter((id) => words.has(id))).toEqual([printedIds[file.employee]]);
        written += statSync(path.join(dir, file.fileName)).size;
      }
      // No file carries the whole payroll's resources: together they stay near the size of the source.
      expect(written).toBeLessThan(3 * pdf.size);

      // What comes out looks exactly like what went in.
      for (const file of [built.files[0], built.files[built.files.length >> 1], built.files[built.files.length - 1]]) {
        file.pages.forEach((page, index) => {
          const before = render(payroll.path, page + 1, path.join(TMP, `proof-${EMPLOYEES}`, `${name}-source`));
          const after = render(path.join(dir, file.fileName), index + 1, path.join(dir, 'rendered'));
          expect(after.equals(before)).toBe(true);
        });
      }
    },
    300_000,
  );
});
