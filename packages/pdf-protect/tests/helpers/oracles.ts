/** Other PDF software, used to judge what protectPdf writes. None of it shares code with the package. */
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

const python = join(import.meta.dirname, '../../../../.venv/bin/python');
const readPdfScript = join(import.meta.dirname, 'read-pdf.py');

export interface ToolResult {
  status: number;
  stdout: string;
  stderr: string;
}

/** What another PDF library made of a file. */
export interface Reading {
  pages: number;
  text: string[];
  title?: string | null;
  outlines?: string[];
  fields?: Record<string, string>;
  links?: string[];
}

/** 'locked' when the library refused the file for want of the right password. */
export type Seen = Reading | 'locked';

export type PythonReader = 'pypdf' | 'pdfium' | 'mupdf' | 'pdfminer';

/** The `encrypt` section of qpdf's JSON report. */
export interface QpdfEncryption {
  capabilities: Record<string, boolean>;
  encrypted: boolean;
  ownerpasswordmatched: boolean;
  userpasswordmatched: boolean;
  parameters: { P: number; R: number; V: number; bits: number; method: string; streammethod: string; stringmethod: string };
}

interface QpdfObject {
  value?: unknown;
  stream?: { dict: Record<string, unknown>; data?: string };
}

function run(command: string, args: readonly string[]): ToolResult {
  // The time limit is for a tool that hangs on a file; nothing here should come near it.
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 30, timeout: 120_000 });
  if (result.error) throw result.error;
  return { status: result.status ?? -1, stdout: result.stdout, stderr: result.stderr };
}

export function hasCommand(command: string): boolean {
  return spawnSync(command, ['--version'], { stdio: 'ignore' }).error === undefined;
}

export function hasPythonReader(reader: PythonReader): boolean {
  if (!existsSync(python)) return false;
  const module = { pypdf: 'pypdf', pdfium: 'pypdfium2', mupdf: 'pymupdf', pdfminer: 'pdfminer' }[reader];
  return spawnSync(python, ['-c', `import ${module}`], { stdio: 'ignore' }).status === 0;
}

/** qpdf exits with 0 when all is well, 3 when it had to warn, 2 on errors such as a wrong password. */
export function qpdf(...args: string[]): ToolResult {
  return run('qpdf', args);
}

function qpdfJson(key: string, file: string, password: string | undefined, extra: string[] = []): unknown {
  const { status, stdout, stderr } = qpdf(
    ...(password === undefined ? [] : [`--password=${password}`]),
    '--json=2',
    `--json-key=${key}`,
    ...extra,
    file,
  );
  if (status !== 0 && status !== 3) throw new Error(`qpdf --json failed on ${file}: ${stderr}`);
  return (JSON.parse(stdout) as Record<string, unknown>)[key];
}

export function qpdfEncryption(file: string, password: string): QpdfEncryption {
  return qpdfJson('encrypt', file, password) as QpdfEncryption;
}

/**
 * Every object qpdf finds in the file, keyed `obj:N G R` plus `trailer`: strings decoded, stream
 * data decrypted but still compressed, and /Length left out of stream dictionaries.
 */
export function qpdfObjects(file: string, password?: string): Record<string, QpdfObject> {
  const report = qpdfJson('qpdf', file, password, ['--json-stream-data=inline', '--decode-level=none']);
  return (report as [unknown, Record<string, QpdfObject>])[1];
}

function references(value: unknown, found: string[] = []): string[] {
  if (typeof value === 'string') {
    if (/^\d+ \d+ R$/.test(value)) found.push(`obj:${value}`);
  } else if (typeof value === 'object' && value !== null) {
    for (const item of Object.values(value)) references(item, found);
  }
  return found;
}

function trailerOf(objects: Record<string, QpdfObject>): Record<string, unknown> {
  return objects.trailer.value as Record<string, unknown>;
}

/** The objects that make up the document: everything the trailer's /Root and /Info lead to. */
function reachable(objects: Record<string, QpdfObject>): Set<string> {
  const trailer = trailerOf(objects);
  const queue = references([trailer['/Root'], trailer['/Info']]);
  const seen = new Set<string>();
  for (let key = queue.pop(); key !== undefined; key = queue.pop()) {
    if (seen.has(key) || !(key in objects)) continue;
    seen.add(key);
    references(objects[key], queue);
  }
  return seen;
}

/**
 * Where the document in `protectedFile`, once qpdf has decrypted it, differs from the one in
 * `original`: object numbers, every value and every byte of stream data are compared. Two
 * differences are let through, both made on purpose: the catalog's /Extensions entry, which
 * AES-256 adds or raises, and a document information dictionary that the original keeps inside
 * its trailer, which becomes an object of its own.
 */
export function documentDifferences(original: string, protectedFile: string, password: string): string[] {
  const before = qpdfObjects(original);
  const after = qpdfObjects(protectedFile, password);
  const differences: string[] = [];
  const root = trailerOf(before)['/Root'];
  const information = trailerOf(before)['/Info'];
  const newInformation = `obj:${String(trailerOf(after)['/Info'])}`;
  const informationMoved = typeof information === 'object' && isDeepStrictEqual(information, after[newInformation]?.value);
  if (trailerOf(after)['/Root'] !== root) differences.push('trailer /Root');
  if (!informationMoved && !isDeepStrictEqual(trailerOf(after)['/Info'], information)) differences.push('trailer /Info');

  const withoutExtensions = (object: QpdfObject | undefined): unknown => {
    if (typeof object?.value !== 'object' || object.value === null) return object;
    const { '/Extensions': _, ...rest } = object.value as Record<string, unknown>;
    return { value: rest };
  };
  const wanted = reachable(before);
  for (const key of wanted) {
    const same =
      key === `obj:${String(root)}`
        ? isDeepStrictEqual(withoutExtensions(before[key]), withoutExtensions(after[key]))
        : isDeepStrictEqual(before[key], after[key]);
    if (!same) differences.push(key);
  }
  for (const key of reachable(after)) {
    if (!wanted.has(key) && !(informationMoved && key === newInformation)) differences.push(`${key} was added`);
  }
  return differences;
}

export function pdftotext(file: string, password?: string): ToolResult {
  return run('pdftotext', [...(password === undefined ? [] : ['-upw', password]), file, '-']);
}

/** Renders every page with poppler and returns the image files' bytes, in page order. */
export function renderPages(file: string, outputDir: string, password?: string): Buffer[] {
  const { status, stderr } = run('pdftoppm', [
    ...(password === undefined ? [] : ['-upw', password]),
    '-r',
    '40',
    '-png',
    file,
    join(outputDir, 'page'),
  ]);
  if (status !== 0) throw new Error(`pdftoppm failed on ${file}: ${stderr}`);
  return readdirSync(outputDir)
    .sort()
    .map((name) => readFileSync(join(outputDir, name)));
}

export interface ReadJob {
  file: string;
  password?: string;
}

/** Reads every job's file with a Python PDF library, in one process. */
export function readAllWith(reader: PythonReader, jobs: ReadJob[]): Seen[] {
  const result = spawnSync(python, [readPdfScript, reader], {
    encoding: 'utf8',
    maxBuffer: 1 << 30,
    input: JSON.stringify(jobs.map(({ file, password }) => ({ file, password: password ?? null }))),
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${reader} failed: ${result.stderr}`);
  return (JSON.parse(result.stdout) as ({ locked: boolean } & Reading)[]).map(({ locked, ...reading }) =>
    locked ? 'locked' : reading,
  );
}

export async function readWithPdfjs(pdf: Uint8Array, password?: string): Promise<Seen> {
  const task = getDocument({ data: pdf.slice(), password, verbosity: 0 });
  try {
    const document = await task.promise;
    const text: string[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      const content = await page.getTextContent();
      text.push(content.items.map((item) => ('str' in item ? item.str : '')).join(' '));
    }
    const { info } = await document.getMetadata();
    const outline = await document.getOutline();
    return {
      pages: document.numPages,
      text,
      title: 'Title' in info && typeof info.Title === 'string' ? info.Title : null,
      outlines: (outline ?? []).map((item) => item.title),
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') return 'locked';
    throw error;
  } finally {
    await task.destroy();
  }
}
