/**
 * ZIP64 at real size, run by hand in Chromium: the library reads an archive of more than 4 GB that
 * Python wrote, then writes two of its own, one with `rewrite` and one with `createZip`, which are
 * downloaded and verified by Python and unzip.
 *
 * It runs in a browser because Node 22 cannot hold such a Blob: `Blob.slice` aborts the process on
 * an offset past 2^32, and `fs.openAsBlob` reports sizes modulo 2^32.
 *
 * It takes several minutes and about 14 GB under packages/zip/.tmp/zip64, removed when it ends.
 * On the server, from the repository root:
 *
 *   ionice -c3 node_modules/.bin/tsx packages/zip/scripts/zip64-check.ts
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, rmSync, statSync, truncateSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, type Page } from 'playwright';
import type { ReadReport } from './zip64-page';

const here = dirname(fileURLToPath(import.meta.url));
const work = join(here, '..', '.tmp', 'zip64');
const FOUR_GB = 2 ** 32;
const ZEROS = 4_500_000_000;

/** What make-large-archive.py says it wrote. */
interface Written {
  name: string;
  size: number;
  crc32: number;
  method: number;
}

/** What tests/zip-oracle.py finds, of which this script uses a part. */
interface Found {
  name: string;
  size: number;
  compressedSize: number;
  crc32: number;
  method: number;
  headerOffset: number;
  sha256: string | null;
  local: { storedSha256: string; flags: number };
}

function python(script: string, ...args: string[]): string {
  return execFileSync('python3', [script, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
}

function oracle(path: string): Found[] {
  return (JSON.parse(python(join(here, '..', 'tests', 'zip-oracle.py'), path)) as { entries: Found[] }).entries;
}

function unzipAccepts(path: string): boolean {
  return spawnSync('unzip', ['-tqq', path], { stdio: 'ignore' }).status === 0;
}

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

function check(what: string, passed: boolean): void {
  if (!passed) throw new Error(`FAILED: ${what}`);
  console.log(`ok   ${what}`);
}

/** Has the page download one of its results, and returns where the browser saved it. */
async function download(page: Page, name: string): Promise<string> {
  const [saved] = await Promise.all([
    page.waitForEvent('download', { timeout: 0 }),
    page.evaluate(`zip64Page.download(${JSON.stringify(name)})`),
  ]);
  return saved.path();
}

async function run(page: Page): Promise<void> {
  const pythonPath = join(work, 'python.zip');
  const written = JSON.parse(python(join(here, 'make-large-archive.py'), pythonPath)) as Written[];
  const [, largeStored, largeDeflated] = written;
  check(
    `Python wrote an archive of ${statSync(pythonPath).size} bytes with two entries past 2^32`,
    largeStored.size > FOUR_GB && largeDeflated.size > FOUR_GB,
  );
  const before = oracle(pythonPath);
  const zerosPath = join(work, 'zeros.bin');
  closeSync(openSync(zerosPath, 'w'));
  truncateSync(zerosPath, ZEROS);
  await page.setInputFiles('#archive', pythonPath);
  await page.setInputFiles('#zeros', zerosPath);

  const report = (await page.evaluate('zip64Page.read()')) as ReadReport;
  check('reading: the browser sees the whole file', report.archiveSize === statSync(pythonPath).size);
  check(
    'reading: every entry has the size, CRC and method Python reported',
    JSON.stringify(report.entries) === JSON.stringify(written),
  );
  check('reading: the small entry before the large ones', report.first === 'first\n'.repeat(100));
  check('reading: the small entry whose offset is past 2^32', report.after === 'after the large entries\n');
  check(
    'reading: the large stored entry comes back whole, with the CRC Python computed',
    report.storedSize === largeStored.size && report.storedCrc === largeStored.crc32,
  );

  const rewrittenSize = (await page.evaluate('zip64Page.rewrite()')) as number;
  const rewrittenPath = await download(page, 'rewritten.zip');
  check('rewrite: the download is complete', statSync(rewrittenPath).size === rewrittenSize);
  check('rewrite: unzip -t accepts the result', unzipAccepts(rewrittenPath));
  const after = oracle(rewrittenPath);
  check(
    'rewrite: Python lists the same entries plus the added one',
    after.map((entry) => entry.name).join() === [...before.map((entry) => entry.name), 'added.txt'].join(),
  );
  check(
    'rewrite: Python extracts the replaced and the added entry',
    after[0].sha256 === sha256('replaced\n') && after[4].sha256 === sha256('added\n'),
  );
  for (const index of [1, 2, 3]) {
    const was = before[index];
    const now = after[index];
    check(
      `rewrite: ${was.name} is carried over byte for byte (${was.size} bytes, stored as ${was.compressedSize})`,
      now.size === was.size &&
        now.crc32 === was.crc32 &&
        now.sha256 === was.sha256 &&
        now.local.storedSha256 === was.local.storedSha256 &&
        (now.local.flags & 0x08) === 0,
    );
  }
  check('rewrite: the last entries lie past 2^32', after[3].headerOffset > FOUR_GB && after[4].headerOffset > FOUR_GB);

  const createdSize = (await page.evaluate('zip64Page.create()')) as number;
  const createdPath = await download(page, 'created.zip');
  check('createZip: the download is complete', statSync(createdPath).size === createdSize);
  check('createZip: unzip -t accepts the result', unzipAccepts(createdPath));
  const [pattern, zeros, tail] = oracle(createdPath);
  check(
    'createZip: the stored entry over 2^32 bytes extracts to what Python wrote',
    pattern.name === 'pattern.bin' &&
      pattern.method === 0 &&
      pattern.size === largeStored.size &&
      pattern.crc32 === largeStored.crc32 &&
      pattern.sha256 === before[1].sha256,
  );
  const zerosHash = execFileSync('sha256sum', [zerosPath], { encoding: 'utf8' }).split(' ')[0];
  check(
    `createZip: the deflated entry over 2^32 bytes (stored as ${zeros.compressedSize}) extracts to its input`,
    zeros.name === 'zeros.bin' && zeros.method === 8 && zeros.size === ZEROS && zeros.sha256 === zerosHash,
  );
  check(
    'createZip: the entry past 2^32 extracts',
    tail.name === 'tail.txt' && tail.headerOffset > FOUR_GB && tail.sha256 === sha256('after the large entries\n'),
  );
}

rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });
const bundle = await build({
  entryPoints: [join(here, 'zip64-page.ts')],
  bundle: true,
  format: 'iife',
  globalName: 'zip64Page',
  write: false,
});
const browser = await chromium.launch({ downloadsPath: work });
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(0);
  await page.setContent('<input type="file" id="archive"><input type="file" id="zeros">');
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  await run(page);
  console.log('ZIP64 check passed');
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}
