import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** What a parser made of one document: a digest of its tree (or the tree as text), or why it refused. */
export type Reading = string | { error: string };

/** lxml-digest.py's entry for a file: one reading, or for an Office file one for each XML part. */
export type FileReading = Reading | Record<string, Reading>;

const root = fileURLToPath(new URL('../../../', import.meta.url));

/** Whether a file was read as a single document. Part names end in ".xml" and the like, never "error". */
export function isSingleReading(reading: FileReading): reading is Reading {
  return typeof reading === 'string' || typeof reading.error === 'string';
}

/** Runs lxml-digest.py over files, a few hundred at a time, and returns its entries by path. */
export function readWithLxml(paths: string[], form: 'digest' | 'text' = 'digest'): Record<string, FileReading> {
  const result: Record<string, FileReading> = {};
  for (let from = 0; from < paths.length; from += 300) {
    const run = spawnSync(
      '.venv/bin/python',
      ['packages/xml/scripts/lxml-digest.py', ...(form === 'text' ? ['--text'] : []), ...paths.slice(from, from + 300)],
      { cwd: root, encoding: 'utf8', maxBuffer: 2 ** 30 },
    );
    if (run.status !== 0) throw new Error(`lxml-digest.py failed: ${run.stderr}`);
    Object.assign(result, JSON.parse(run.stdout));
  }
  return result;
}
