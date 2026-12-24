/**
 * Office files through `rewrite`, run by hand: Word, Excel and PowerPoint files written by
 * python-docx, openpyxl and python-pptx, and the same three saved again by LibreOffice (whose
 * packages use data descriptors), each get a company name replaced in their XML parts. The results
 * must open in the Python libraries and convert to PDF in LibreOffice, with the new name in both.
 *
 * On the server, from the repository root:
 *
 *   node_modules/.bin/tsx packages/zip/scripts/office-check.ts
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, openAsBlob, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openZip } from '../src/index';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..');
const work = join(here, '..', '.tmp', 'office-check');
const venvPython = join(root, '.venv', 'bin', 'python');
// A profile of its own: LibreOffice instances that share one block each other.
const profile = `/tmp/odt-lo-zip-${process.pid}`;

const OLD = 'ACME Corp';
const NEW = 'Initech LLC';
const FORMATS = ['docx', 'xlsx', 'pptx'];

/** What tests/zip-oracle.py finds, of which this script uses a part. */
interface Found {
  name: string;
  local: { storedSha256: string; flags: number };
}

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed:\n${result.stdout}${result.stderr}`);
  return result.stdout;
}

function check(what: string, passed: boolean): void {
  if (!passed) throw new Error(`FAILED: ${what}`);
  console.log(`ok   ${what}`);
}

function convert(format: string, outDir: string, files: string[]): void {
  run('soffice', [`-env:UserInstallation=file://${profile}`, '--headless', '--convert-to', format, '--outdir', outDir, ...files]);
}

function oracle(path: string): Found[] {
  return (JSON.parse(run('python3', [join(here, '..', 'tests', 'zip-oracle.py'), path])) as { entries: Found[] }).entries;
}

/** Replaces the company name in every XML part that mentions it, and returns the names of those parts. */
async function replaceCompany(sourcePath: string, targetPath: string): Promise<string[]> {
  const archive = await openZip(await openAsBlob(sourcePath));
  const changes = new Map<string, Uint8Array>();
  for (const entry of archive.entries) {
    if (!/\.(xml|rels)$/.test(entry.name)) continue;
    const xml = new TextDecoder().decode(await archive.read(entry));
    if (xml.includes(OLD)) changes.set(entry.name, new TextEncoder().encode(xml.replaceAll(OLD, NEW)));
  }
  const result = await archive.rewrite(changes);
  writeFileSync(targetPath, new Uint8Array(await result.arrayBuffer()));
  return [...changes.keys()];
}

async function main(): Promise<void> {
  const fromLibrary = join(work, 'library');
  const fromLibreOffice = join(work, 'libreoffice');
  const rewritten = join(work, 'rewritten');
  const pdfs = join(work, 'pdf');
  mkdirSync(rewritten, { recursive: true });

  run(venvPython, [join(here, 'office-docs.py'), 'make', fromLibrary]);
  for (const format of FORMATS) convert(format, fromLibreOffice, [join(fromLibrary, `sample.${format}`)]);

  const results: string[] = [];
  for (const [writer, folder] of [
    ['library', fromLibrary],
    ['libreoffice', fromLibreOffice],
  ]) {
    for (const format of FORMATS) {
      const source = join(folder, `sample.${format}`);
      const target = join(rewritten, `${writer}-sample.${format}`);
      const label = `${writer} ${format}`;
      const changed = await replaceCompany(source, target);
      check(`${label}: the name was found and replaced in ${changed.join(', ')}`, changed.length > 0);

      run('unzip', ['-tqq', target]);
      check(`${label}: python -m zipfile -t and unzip -t accept the result`, run('python3', ['-m', 'zipfile', '-t', target]).trim() === 'Done testing');

      const before = oracle(source);
      const after = oracle(target);
      const untouched = before.filter((entry) => !changed.includes(entry.name));
      check(
        `${label}: the other ${untouched.length} parts are byte for byte what they were, now without data descriptors`,
        after.length === before.length &&
          untouched.every((was) => after.find((now) => now.name === was.name)?.local.storedSha256 === was.local.storedSha256) &&
          after.every((now) => (now.local.flags & 0x08) === 0),
      );
      const descriptors = before.filter((entry) => (entry.local.flags & 0x08) !== 0).length;
      console.log(`     (${descriptors} of ${before.length} entries in the source had data descriptors)`);

      const text = run(venvPython, [join(here, 'office-docs.py'), 'text', target]);
      check(`${label}: the Python library opens it and reads the new name`, text.includes(NEW) && !text.includes(OLD));
      results.push(target);
    }
  }

  convert('pdf', pdfs, results);
  for (const target of results) {
    const name = target.slice(rewritten.length + 1);
    const pdf = join(pdfs, name.replace(/\.\w+$/, '.pdf'));
    check(`${name}: LibreOffice converts it to a PDF`, readFileSync(pdf).subarray(0, 5).toString() === '%PDF-');
    const text = run('pdftotext', [pdf, '-']);
    check(`${name}: the PDF shows the new name`, text.includes(NEW) && !text.includes(OLD));
  }
}

rmSync(work, { recursive: true, force: true });
try {
  await main();
  console.log('Office check passed');
} finally {
  rmSync(profile, { recursive: true, force: true });
}
