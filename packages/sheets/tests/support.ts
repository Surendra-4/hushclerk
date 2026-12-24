import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, openAsBlob, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SheetData } from '../src/index';

const here = dirname(fileURLToPath(import.meta.url));
const scratch = join(here, '..', '.tmp', 'tests');
/** The project's Python environment, which has openpyxl. Present on the build server. */
const venvPython = join(here, '..', '..', '..', '.venv', 'bin', 'python');

/** A fixture as a file-backed Blob, like a File in a browser. */
export function fixture(name: string): Promise<Blob> {
  return openAsBlob(join(here, 'fixtures', name));
}

/** What scripts/make-fixtures.py recorded openpyxl reading from the fixture workbook of that name. */
export function expectedSheets(name: string): SheetData[] {
  return JSON.parse(readFileSync(join(here, 'fixtures', `${name}.json`), 'utf8')) as SheetData[];
}

export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

/** Writes a Blob into the package's scratch folder, for the tools that need a file, and returns its path. */
export async function saveScratch(name: string, blob: Blob): Promise<string> {
  mkdirSync(scratch, { recursive: true });
  const path = join(scratch, name);
  writeFileSync(path, new Uint8Array(await blob.arrayBuffer()));
  return path;
}

/** An empty folder of that name in the package's scratch folder. */
function scratchFolder(name: string): string {
  const path = join(scratch, name);
  rmSync(path, { recursive: true, force: true });
  mkdirSync(path, { recursive: true });
  return path;
}

function runs(command: string, args: string[]): boolean {
  return spawnSync(command, args, { stdio: 'ignore' }).status === 0;
}

function output(command: string, args: string[], timeout?: number): string {
  const run = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 28, timeout });
  if (run.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed: ${run.stderr}${run.error?.message ?? ''}`);
  }
  return run.stdout;
}

/** Which of the programs that judge the files this library writes are installed. All are on the build server. */
export const hasOpenpyxl = existsSync(venvPython) && runs(venvPython, ['-c', 'import openpyxl']);
export const hasXmllint = runs('xmllint', ['--version']) && runs('python3', ['--version']);
export const hasLibreOffice = hasOpenpyxl && runs('which', ['soffice']);
export const hasFileCommand = runs('file', ['--version']);

export interface OracleCell {
  /** Dates come as ISO 8601 text. */
  value: string | number | boolean | null;
  /** s: text, n: number, b: boolean, d: date. */
  type: string;
  format: string;
  bold: boolean;
}

export interface OracleSheet {
  name: string;
  /** Top-left cell of the pane that scrolls, when panes are frozen. */
  frozen: string | null;
  widths: Record<string, number>;
  rows: OracleCell[][];
}

/** A workbook as openpyxl loads it: see xlsx-oracle.py. */
export function openpyxlSheets(path: string): OracleSheet[] {
  return JSON.parse(output(venvPython, [join(here, 'xlsx-oracle.py'), 'cells', path])) as OracleSheet[];
}

/** Extracts a package with Python's zipfile and has xmllint parse every part. Returns the part names. */
export function wellFormedParts(path: string): string[] {
  const folder = scratchFolder(`${basename(path)}.parts`);
  output('python3', ['-m', 'zipfile', '-e', path, folder]);
  const parts = readdirSync(folder, { recursive: true, encoding: 'utf8' }).filter(
    (name) => name.endsWith('.xml') || name.endsWith('.rels'),
  );
  output('xmllint', ['--noout', ...parts.map((name) => join(folder, name))]);
  return parts.map((name) => name.replaceAll('\\', '/')).sort();
}

/**
 * Converts a workbook to CSV with LibreOffice, every sheet into a file of its own with cells as
 * they are displayed, and returns the rows by sheet name as Python's csv module reads them.
 */
export function libreOfficeRows(path: string): Record<string, string[][]> {
  const folder = scratchFolder(`${basename(path)}.csv`);
  // A profile of its own, or LibreOffice instances started by other test runs block each other.
  const profile = join(tmpdir(), `odt-lo-sheets-${process.pid}`);
  // Comma, double quote, UTF-8, from line 1, cells as shown, one file per sheet.
  const filter = 'csv:Text - txt - csv (StarCalc):44,34,76,1,,0,false,true,false,false,false,-1';
  try {
    output(
      'soffice',
      [`-env:UserInstallation=file://${profile}`, '--headless', '--convert-to', filter, '--outdir', folder, path],
      240_000,
    );
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
  const files = readdirSync(folder).map((name) => join(folder, name));
  const rowsByFile = JSON.parse(output(venvPython, [join(here, 'xlsx-oracle.py'), 'csv', ...files])) as Record<
    string,
    string[][]
  >;
  // LibreOffice names each file "<workbook>-<sheet>.csv".
  const prefix = `${basename(path).replace(/\.[^.]*$/, '')}-`;
  return Object.fromEntries(
    Object.entries(rowsByFile).map(([file, rows]) => [basename(file, '.csv').slice(prefix.length), rows]),
  );
}

/**
 * The XML Schemas published with ECMA-376, fifth edition: those of Part 4 (Transitional) in
 * corpus/ecma/xsd and those of Part 2 (packaging) in corpus/ecma/opc. Not in the repository.
 */
const schemas = join(here, '..', 'corpus', 'ecma');
export const hasSchemas =
  hasXmllint && existsSync(join(schemas, 'xsd', 'sml.xsd')) && existsSync(join(schemas, 'opc', 'opc-relationships.xsd'));

/** What xmllint reports when it validates every part of a workbook against its schema: nothing, for a valid one. */
export function schemaViolations(path: string): string[] {
  const folder = scratchFolder(`${basename(path)}.schema`);
  output('python3', ['-m', 'zipfile', '-e', path, folder]);
  const violations: string[] = [];
  for (const name of readdirSync(folder, { recursive: true, encoding: 'utf8' })) {
    const part = join(folder, name);
    let schema: string;
    if (name === '[Content_Types].xml') {
      schema = join(schemas, 'opc', 'opc-contentTypes.xsd');
    } else if (name.endsWith('.rels')) {
      schema = join(schemas, 'opc', 'opc-relationships.xsd');
    } else if (name.endsWith('.xml')) {
      schema = join(schemas, 'xsd', 'sml.xsd');
      // The published schema leaves no room for xml:space on text, which Excel itself writes.
      writeFileSync(part, readFileSync(part, 'utf8').replaceAll(' xml:space="preserve"', ''));
    } else {
      continue;
    }
    const run = spawnSync('xmllint', ['--noout', '--schema', schema, part], { encoding: 'utf8' });
    if (run.status !== 0) violations.push(`${name}: ${run.stderr.trim()}`);
  }
  return violations;
}

/** The MIME type libmagic finds in a file's content, as upload forms that check file types do. */
export function sniffedType(path: string): string {
  return output('file', ['--brief', '--mime-type', path]).trim();
}
