/**
 * Runs the engine over the corpus, one file at a time in a child process, so that a file that
 * crashes or hangs the engine is recorded and the run goes on with the next one.
 *
 *   npx tsx packages/replace/scripts/corpus/run.ts <label> [text a path must contain | @file listing paths]
 *
 * Results go to packages/replace/.tmp/corpus/<label>/: engine.jsonl with a line for each file, and
 * the rewritten files under out/, half/ and alt/. Then run oracle.py, libreoffice.py and report.py
 * with the same label for the checks that need an independent reader, and for the report.
 */
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { listCorpus, RUNS_ROOT, type CorpusFile } from './files';

const WORKER = fileURLToPath(new URL('./engine-worker.ts', import.meta.url));

/** What a browser tab gives a page, roughly: a file that needs more fails for a visitor too. */
const HEAP_MEGABYTES = 4096;

/** How long one file may take before the worker is taken to hang. The machine is shared and slow. */
function timeLimit(file: CorpusFile): number {
  return 180_000 + (file.bytes / (1024 * 1024)) * 90_000;
}

/** Runs the worker from `first` on. Resolves with the index of the file it died on, or -1 when it finished. */
function runWorker(runFolder: string, files: readonly CorpusFile[], first: number): Promise<{ index: number; why: string }> {
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [`--max-old-space-size=${HEAP_MEGABYTES}`, ...process.execArgv, WORKER, runFolder, String(first)],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let current = -1;
    let timedOut = false;
    let errors = '';
    let timer: NodeJS.Timeout | undefined;
    createInterface({ input: child.stdout }).on('line', (line) => {
      const started = /^start (\d+)$/.exec(line);
      if (started === null) return;
      current = Number(started[1]);
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeLimit(files[current]));
    });
    child.stderr.on('data', (chunk: Buffer) => {
      errors = (errors + chunk.toString('utf8')).slice(-1500);
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0) resolve({ index: -1, why: '' });
      else if (timedOut) resolve({ index: current, why: 'no result within the time limit' });
      else resolve({ index: current, why: `the process ended with ${signal ?? `code ${code}`}: ${errors.trim()}` });
    });
  });
}

const [label, only] = process.argv.slice(2);
if (label === undefined) throw new Error('Give the run a label.');
const runFolder = join(RUNS_ROOT, label);
for (const folder of ['out', 'half', 'alt']) mkdirSync(join(runFolder, folder), { recursive: true });

// With "@list.txt", the run takes the paths that file lists: the failing files of an earlier run, say.
const listed = only?.startsWith('@') ? new Set(readFileSync(only.slice(1), 'utf8').split('\n')) : undefined;
const wanted = (path: string): boolean => (listed !== undefined ? listed.has(path) : only === undefined || path.includes(only));
// A tab or line break in a name would break the one-line-per-file lists.
const files = listCorpus().filter((file) => !/[\t\n\r]/.test(file.path) && wanted(file.path));
writeFileSync(join(runFolder, 'files.tsv'), files.map((file) => `${file.key}\t${file.bytes}\t${file.path}\n`).join(''));

const results = join(runFolder, 'engine.jsonl');
// A run that was interrupted carries on after the last file it recorded.
let next = existsSync(results) ? readFileSync(results, 'utf8').split('\n').filter((line) => line !== '').length : 0;
while (next < files.length) {
  const { index, why } = await runWorker(runFolder, files, next);
  if (index < 0) break;
  // The worker died before it could start a file: that is the harness failing, not a file.
  if (index < next) throw new Error(`The worker did not start: ${why}`);
  const { path, key, bytes } = files[index];
  appendFileSync(results, `${JSON.stringify({ path, key, bytes, failures: [{ check: 'crash', detail: why }] })}\n`);
  next = index + 1;
}
console.log(`${files.length} files; results in ${results}`);
