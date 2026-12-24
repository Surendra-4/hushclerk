import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openAsBlob, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const scratch = join(here, '..', '.tmp', 'tests');

export interface ManifestEntry {
  name: string;
  isDirectory: boolean;
  size: number;
  compressedSize: number;
  crc32: number;
  method: number;
  /** Year, month (1-12), day, hour, minute, second, as zipfile reports them. */
  modified: number[];
  encrypted: boolean;
  /** Hash of the content, or null for an entry no reader here can extract. */
  sha256: string | null;
}

/** What scripts/make-fixtures.py put into each archive under tests/fixtures. */
export const manifest = JSON.parse(readFileSync(join(here, 'fixtures', 'manifest.json'), 'utf8')) as Record<
  string,
  { entries: ManifestEntry[] }
>;

export function fixturePath(name: string): string {
  return join(here, 'fixtures', name);
}

/** A fixture as a file-backed Blob, like a File in a browser: nothing is in memory until it is read. */
export function fixture(name: string): Promise<Blob> {
  return openAsBlob(fixturePath(name));
}

export async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

/** The Date a DOS timestamp stands for: local time. */
export function localDate([year, month, day, hour, minute, second]: number[]): Date {
  return new Date(year, month - 1, day, hour, minute, second);
}

/** Deterministic bytes that do not compress. */
export function noise(size: number, seed: number): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(size);
  let state = seed >>> 0 || 1;
  for (let at = 0; at < size; at++) {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    bytes[at] = state;
  }
  return bytes;
}

/**
 * Makes `blob` and every slice cut from it record the size of each read in `reads`, and of each
 * slice in `cuts`. The slices stay real Blobs, so they can still become parts of another Blob,
 * which reads nothing: a slice that was cut but never read is one that went into a result as it is.
 */
export function tracked(blob: Blob, reads: number[], cuts: number[] = []): Blob {
  const { slice, arrayBuffer, stream } = Blob.prototype;
  return Object.assign(blob, {
    slice: (...range: Parameters<Blob['slice']>) => {
      const piece = slice.apply(blob, range);
      cuts.push(piece.size);
      return tracked(piece, reads, cuts);
    },
    arrayBuffer: () => {
      reads.push(blob.size);
      return arrayBuffer.call(blob);
    },
    stream: () => {
      reads.push(blob.size);
      return stream.call(blob);
    },
  });
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

/** Writes a Blob into the package's scratch folder, for the tools that need a file, and returns its path. */
export async function saveScratch(name: string, blob: Blob): Promise<string> {
  mkdirSync(scratch, { recursive: true });
  const path = join(scratch, name);
  writeFileSync(path, await bytesOf(blob));
  return path;
}

function runs(command: string, args: string[]): boolean {
  return spawnSync(command, args, { stdio: 'ignore' }).status === 0;
}

/** Whether Python and Info-ZIP's unzip are installed to judge archives this library writes. */
export const hasOtherTools = runs('python3', ['--version']) && runs('unzip', ['-v']);

/** The project's Python environment, which has python-docx. Present on the build server. */
const venvPython = join(here, '..', '..', '..', '.venv', 'bin', 'python');
export const hasPythonDocx = existsSync(venvPython) && runs(venvPython, ['-c', 'import docx']);

/** Throws unless `python -m zipfile -t` and `unzip -t` both extract every entry and find its CRC right. */
export function expectToolsAccept(path: string): void {
  const python = spawnSync('python3', ['-m', 'zipfile', '-t', path], { encoding: 'utf8' });
  // zipfile exits with 0 even when it names a corrupted entry, so the output has to be exactly this.
  if (python.status !== 0 || python.stdout.trim() !== 'Done testing') {
    throw new Error(`python -m zipfile -t rejected ${path}: ${python.stdout}${python.stderr}`);
  }
  const unzip = spawnSync('unzip', ['-tqq', path], { encoding: 'utf8' });
  if (unzip.status !== 0) throw new Error(`unzip -t rejected ${path}: ${unzip.stdout}${unzip.stderr}`);
}

export interface OracleEntry {
  name: string;
  size: number;
  compressedSize: number;
  crc32: number;
  method: number;
  flags: number;
  modified: number[];
  /** Hex of the raw comment and extra-field bytes. */
  comment: string;
  extra: string;
  madeBySystem: number;
  versionNeeded: number;
  internalAttributes: number;
  externalAttributes: number;
  headerOffset: number;
  local: {
    signature: number;
    version: number;
    flags: number;
    method: number;
    crc32: number;
    compressedSize: number;
    size: number;
    name: string;
    extra: string;
    /** Hash of the entry's data as stored, still compressed. */
    storedSha256: string;
  };
  /** Hash of the extracted content, or null with `unreadable` saying why. */
  sha256: string | null;
  unreadable: string | null;
}

export interface OracleReport {
  comment: string;
  entries: OracleEntry[];
}

/** What Python's zipfile makes of an archive: see zip-oracle.py. */
export function oracle(path: string): OracleReport {
  const run = spawnSync('python3', [join(here, 'zip-oracle.py'), path], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (run.status !== 0) throw new Error(`zip-oracle.py failed on ${path}: ${run.stderr}`);
  return JSON.parse(run.stdout) as OracleReport;
}

/** Paragraph texts of a .docx as python-docx reads them. */
export function docxParagraphs(path: string): string[] {
  const script = 'import docx, json, sys; print(json.dumps([p.text for p in docx.Document(sys.argv[1]).paragraphs]))';
  const run = spawnSync(venvPython, ['-c', script, path], { encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`python-docx could not open ${path}: ${run.stderr}`);
  return JSON.parse(run.stdout) as string[];
}
