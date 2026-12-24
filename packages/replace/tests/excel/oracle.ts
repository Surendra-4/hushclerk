import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const PYTHON = fileURLToPath(new URL('../../../../.venv/bin/python', import.meta.url));
const SCRIPT = fileURLToPath(new URL('./oracle.py', import.meta.url));
const SCRATCH = fileURLToPath(new URL('../../.tmp/oracles/', import.meta.url));

/** True where the tools oracle.py drives are installed: the project's Python environment and LibreOffice. */
export const oraclesInstalled = existsSync(PYTHON) && spawnSync('soffice', ['--version']).status === 0;

/** A sheet as openpyxl reads it. */
export interface SheetReading {
  cells: Record<string, string | number | boolean>;
  notes: Record<string, string>;
  links: Record<string, string>;
  tables: Record<string, { ref: string; columns: string[] }>;
}

/** What the tools outside this engine make of one file; see oracle.py. */
export interface Reading {
  /** The parts xmllint does not accept as well-formed, with its reason. */
  rejected: string[];
  /** The file as openpyxl, python-docx or python-pptx loads it; `error` when the library cannot. */
  model: {
    error?: string;
    sheets?: Record<string, SheetReading>;
    properties?: Record<string, string | null>;
    custom?: Record<string, string | number>;
    links?: string[];
  };
  /** LibreOffice's CSV export of each sheet, by sheet name. */
  csv: Record<string, string | null>;
  /** The text and the document information of LibreOffice's PDF export. */
  pdf: { text: string; info: Record<string, string> } | null;
}

/**
 * Writes files into a scratch folder of their own, named `run`, and has xmllint, the Python
 * Office libraries and LibreOffice read them. The result is keyed by file name.
 */
export async function readWithOracles(run: string, files: ReadonlyMap<string, Blob>): Promise<Record<string, Reading>> {
  const folder = join(SCRATCH, run);
  await rm(folder, { recursive: true, force: true });
  await mkdir(folder, { recursive: true });
  const paths: string[] = [];
  for (const [name, file] of files) {
    const path = join(folder, name);
    await writeFile(path, new Uint8Array(await file.arrayBuffer()));
    paths.push(path);
  }
  const { stdout } = await promisify(execFile)(PYTHON, [SCRIPT, join(folder, 'work'), ...paths], {
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(stdout) as Record<string, Reading>;
}
