import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(here, '..', '..', '..');
const scratch = join(packageRoot, '.tmp', 'tests');
/** The project's Python environment, which has openpyxl. Present on the build server. */
const venvPython = join(packageRoot, '..', '..', '.venv', 'bin', 'python');
/** OFL Noto fonts, downloaded on the build server and not kept in the repository. */
const fonts = join(packageRoot, 'corpus', 'fonts');

function runs(command: string, args: string[]): boolean {
  return spawnSync(command, args, { stdio: 'ignore' }).status === 0;
}

function output(command: string, args: string[]): string {
  const run = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed: ${run.stderr}${run.error?.message ?? ''}`);
  }
  return run.stdout;
}

/** Which of the programs that judge the exported files are installed. All are on the build server. */
export const hasOpenpyxl = existsSync(venvPython) && runs(venvPython, ['-c', 'import openpyxl']);
export const hasPdfTools = runs('qpdf', ['--version']) && runs('pdftotext', ['-v']) && runs('pdfinfo', ['-v']);

/** Writes a Blob into the package's scratch folder, for the tools that need a file, and returns its path. */
export async function saveScratch(name: string, blob: Blob): Promise<string> {
  mkdirSync(scratch, { recursive: true });
  const path = join(scratch, name);
  writeFileSync(path, new Uint8Array(await blob.arrayBuffer()));
  return path;
}

export interface OracleCell {
  /** Dates come as ISO 8601 text. */
  value: string | number | boolean | null;
  /** s: text, n: number, b: boolean, d: date. */
  type: string;
  format: string;
}

export interface OracleSheet {
  name: string;
  rows: OracleCell[][];
}

/** A workbook as openpyxl loads it: see read-xlsx.py. */
export function openpyxlSheets(path: string): OracleSheet[] {
  return JSON.parse(output(venvPython, [join(here, 'read-xlsx.py'), path])) as OracleSheet[];
}

/** Whether the named font files are all in the package's corpus. */
export function hasFonts(...names: string[]): boolean {
  return names.every((name) => existsSync(join(fonts, name)));
}

export function font(name: string): Uint8Array {
  return new Uint8Array(readFileSync(join(fonts, name)));
}

/** What `qpdf --check` says about a file; it throws when qpdf finds the file damaged. */
export function qpdfCheck(path: string): string {
  return output('qpdf', ['--check', path]);
}

/** The text of each page as poppler extracts it, with the layout kept. */
export function pdfPages(path: string): string[] {
  const pages = output('pdftotext', ['-layout', '-enc', 'UTF-8', path, '-']).split('\f');
  // pdftotext ends every page with a form feed, so nothing follows the last one.
  return pages.slice(0, -1);
}

/** The fields of `pdfinfo`, such as Pages, Title and "Page size". */
export function pdfInfo(path: string): Record<string, string> {
  const info: Record<string, string> = {};
  for (const line of output('pdfinfo', [path]).split('\n')) {
    const colon = line.indexOf(':');
    if (colon > 0) info[line.slice(0, colon)] = line.slice(colon + 1).trim();
  }
  return info;
}

/** The fonts of a file as `pdffonts` lists them: one line each, with whether it is embedded and a subset. */
export function pdfFonts(path: string): string[] {
  return output('pdffonts', [path]).split('\n').slice(2).filter((line) => line.trim() !== '');
}
