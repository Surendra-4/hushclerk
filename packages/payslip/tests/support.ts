import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openZip } from '@odt/zip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import type { AnalysisProblem, EmployeeList, PayslipAnalysis } from '../src/index';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../../..');

/** The small payrolls kept in the repository: twelve employees each. */
export const FIXTURES = path.join(HERE, 'fixtures');
/** Scratch space that is never committed. */
export const TMP = path.resolve(HERE, '../.tmp');

export type Flagged = Pick<AnalysisProblem, 'kind' | 'pages' | 'employees'>;

/** A payroll PDF with its employee list and what a correct analysis says about it. */
export interface Payroll {
  name: string;
  pdf: Blob;
  path: string;
  list: EmployeeList;
  passwordColumn: number;
  /** Every employee's ID as the payslips print it, which may be padded differently from the list. */
  printedIds: string[];
  /** The employee every page really belongs to. */
  pages: (number | null)[];
  problems: Flagged[];
  period: { year: number; month: number };
}

/** The .json that scripts/make-payroll-pdf.py writes next to each PDF. */
interface Truth extends EmployeeList {
  passwordColumn: number;
  printedIds: string[];
  pages: (number | null)[];
  problems: Flagged[];
  period: { year: number; month: number };
}

/** Loads a payroll written by scripts/make-payroll-pdf.py. */
export function loadPayroll(name: string, dir = FIXTURES): Payroll {
  const file = path.join(dir, `${name}.pdf`);
  const truth: Truth = JSON.parse(readFileSync(path.join(dir, `${name}.json`), 'utf8'));
  const { headers, rows, idColumn, nameColumn, passwordColumn, printedIds, pages, problems, period } = truth;
  return {
    name,
    pdf: new Blob([readFileSync(file)], { type: 'application/pdf' }),
    path: file,
    list: { headers, rows, idColumn, nameColumn },
    passwordColumn,
    printedIds,
    pages,
    problems,
    period,
  };
}

/** The problems of an analysis without their wording, in the order the generator records them. */
export function flagged(analysis: PayslipAnalysis): Flagged[] {
  return analysis.problems
    .map(({ kind, pages, employees }) => ({ kind, pages, employees }))
    .sort(
      (a, b) =>
        (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || compare(a.pages, b.pages) || compare(a.employees, b.employees),
    );
}

function compare(a: readonly number[], b: readonly number[]): number {
  for (let index = 0; index < Math.min(a.length, b.length); index++) {
    if (a[index] !== b[index]) return a[index] - b[index];
  }
  return a.length - b.length;
}

/** A line of text, or text put at a place of its own (points from the bottom left corner). */
export type Line = string | { text: string; x: number; y: number };

/** A PDF with one page per entry, each showing the given lines of text one under the other. */
export async function pdfOfPages(pages: readonly (readonly Line[])[]): Promise<Blob> {
  const document = await PDFDocument.create();
  const font = await document.embedFont(StandardFonts.Helvetica);
  for (const lines of pages) {
    const page = document.addPage([595, 842]);
    lines.forEach((line, index) => {
      const { text, x, y } = typeof line === 'string' ? { text: line, x: 50, y: 780 - index * 18 } : line;
      page.drawText(text, { x, y, size: 11, font });
    });
  }
  return pdfBlob(await document.save());
}

/** PDF bytes as the Blob a visitor's file would be. */
export function pdfBlob(bytes: Uint8Array): Blob {
  // Copied: pdf-lib's bytes are typed as possibly shared memory, which a Blob does not take.
  return new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
}

/** A list of IDs and names, as `[id, name]` pairs. */
export function listOf(people: readonly (readonly [id: string, name: string])[]): EmployeeList {
  return { headers: ['ID', 'Name'], rows: people.map(([id, name]) => [id, name]), idColumn: 0, nameColumn: 1 };
}

/** Whether a command-line tool is installed. */
export function hasTool(tool: string): boolean {
  return spawnSync(tool, ['--version'], { stdio: 'ignore' }).error === undefined;
}

/** Runs a tool and returns what it printed. */
export function run(tool: string, args: readonly string[]): string {
  return execFileSync(tool, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

/**
 * Generates payrolls of `employees` people each into a folder under .tmp, once, and returns the
 * folder. Needs the project's Python environment, which has reportlab.
 */
export function generatePayrolls(employees: number): string {
  const dir = path.join(TMP, `payroll-${employees}`);
  if (!existsSync(path.join(dir, 'two-page.json'))) {
    mkdirSync(dir, { recursive: true });
    const script = path.resolve(HERE, '../scripts/make-payroll-pdf.py');
    run(path.join(ROOT, '.venv/bin/python'), [script, dir, '--employees', String(employees)]);
  }
  return dir;
}

/** Unpacks a ZIP into a new folder under .tmp and returns the folder and the entry names. */
export async function unpack(zip: Blob, folder: string): Promise<{ dir: string; names: string[] }> {
  const dir = path.join(TMP, folder);
  mkdirSync(dir, { recursive: true });
  const archive = await openZip(zip);
  for (const entry of archive.entries) writeFileSync(path.join(dir, entry.name), await archive.read(entry));
  return { dir, names: archive.entries.map((entry) => entry.name) };
}
