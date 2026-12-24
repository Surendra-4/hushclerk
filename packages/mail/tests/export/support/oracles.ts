import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(here, '..', '..', '..');
const scratch = join(packageRoot, '.tmp', 'tests', 'export');
/** The project's Python environment, which has openpyxl and pypdf. Present on the build server. */
const venvPython = join(packageRoot, '..', '..', '.venv', 'bin', 'python');
const mailOracle = join(here, '..', 'mail-oracle.py');
const fileOracle = join(here, '..', 'file-oracle.py');
/**
 * OFL-licensed Noto fonts for the PDF tests. They are not committed: on the build server they
 * were downloaded from the Noto project's repositories into this folder.
 */
const fontFolder = join(packageRoot, 'corpus', 'fonts');

function runs(command: string, args: string[]): boolean {
  return spawnSync(command, args, { stdio: 'ignore' }).status === 0;
}

function output(command: string, args: string[]): string {
  const run = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 1 << 29 });
  if (run.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} failed: ${run.stdout}${run.stderr}${run.error?.message ?? ''}`);
  }
  return run.stdout;
}

/** Which of the independent readers that judge the exports are installed. All are on the build server. */
export const hasPython = existsSync(venvPython) && runs(venvPython, ['-c', 'import openpyxl, pypdf']);
export const hasPdfTools = runs('qpdf', ['--version']) && runs('pdftotext', ['-v']) && runs('pdffonts', ['-v']);
export const hasFonts = existsSync(join(fontFolder, 'NotoSans-Regular.ttf'));

export function sha256(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export function utf8(text: string): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(text);
}

export async function bytesOf(blob: Blob): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await blob.arrayBuffer());
}

export async function textOf(blob: Blob): Promise<string> {
  return new TextDecoder().decode(await blob.arrayBuffer());
}

/** Deterministic bytes that do not compress and cover every byte value. */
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
 * Makes `blob`, and every slice cut from it, add the size of each read to `reads`. Cutting a
 * slice reads nothing, so handing one on unread records nothing.
 */
export function tracked(blob: Blob, reads: number[]): Blob {
  const { slice, arrayBuffer } = Blob.prototype;
  return Object.assign(blob, {
    slice: (...range: Parameters<Blob['slice']>) => tracked(slice.apply(blob, range), reads),
    arrayBuffer: () => {
      reads.push(blob.size);
      return arrayBuffer.call(blob);
    },
  });
}

/** Writes bytes into the package's scratch folder, for the tools that need a file, and returns the path. */
export async function saveScratch(name: string, data: Blob | Uint8Array): Promise<string> {
  mkdirSync(scratch, { recursive: true });
  const path = join(scratch, name);
  writeFileSync(path, data instanceof Blob ? await bytesOf(data) : data);
  return path;
}

/** A font file from the test font folder. */
export function font(name: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync(join(fontFolder, name)));
}

export function hasFont(name: string): boolean {
  return existsSync(join(fontFolder, name));
}

export interface ParsedAddress {
  /** The display name as policy.default gives it. */
  name: string;
  /**
   * The display name decoded as RFC 2047 6.2 prescribes, by Python's older email.header API.
   * policy.default (Python 3.12) differs for a name written as several encoded words: it keeps
   * the white space between them, which the standard says to drop.
   */
  rfc2047Name: string | null;
  local: string;
  domain: string;
}

export interface ParsedPart {
  type: string;
  disposition: string | null;
  filename: string | null;
  contentId: string | null;
  encoding: string | null;
  params: Record<string, string>;
  defects: string[];
  headerDefects: Record<string, string[]>;
  parts?: ParsedPart[];
  size?: number;
  sha256?: string;
  text?: string;
  base64?: string;
}

/** A message as Python's email package (policy=default) reads it: see mail-oracle.py. */
export interface ParsedMessage {
  headers: [string, string][];
  subject: string | null;
  /** ISO 8601 with offset. */
  date: string | null;
  addresses: Record<'From' | 'To' | 'Cc' | 'Bcc' | 'Reply-To', ParsedAddress[] | null>;
  messageId: string | null;
  inReplyTo: string | null;
  references: string | null;
  mimeVersion: string | null;
  tree: ParsedPart;
  longestLine: number;
  longestHeaderLine: number;
  bareLineBreaks: number;
  headIsAscii: boolean;
}

let scratchFiles = 0;

/** Parses .eml files with Python's email package. */
export async function parseEml(...emls: Blob[]): Promise<ParsedMessage[]> {
  const paths: string[] = [];
  for (const eml of emls) paths.push(await saveScratch(`oracle-${process.pid}-${scratchFiles++}.eml`, eml));
  const parsed = JSON.parse(output(venvPython, [mailOracle, 'eml', ...paths])) as ParsedMessage[];
  for (const path of paths) rmSync(path);
  return parsed;
}

export interface MboxMessage {
  /** The "From " line without "From ". */
  from: string;
  rawBase64: string;
  parsed: ParsedMessage;
}

/** Opens an mbox file with Python's mailbox.mbox and returns the messages it finds. */
export async function readMbox(mbox: Blob): Promise<MboxMessage[]> {
  const path = await saveScratch(`oracle-${process.pid}-${scratchFiles++}.mbox`, mbox);
  const messages = JSON.parse(output(venvPython, [mailOracle, 'mbox', path])) as MboxMessage[];
  rmSync(path);
  return messages;
}

/** All leaves of a parsed message, in order. */
export function leaves(part: ParsedPart): ParsedPart[] {
  return part.parts === undefined ? [part] : part.parts.flatMap(leaves);
}

/** "mixed(alternative(plain, related(html, png)), pdf)": the shape of a parsed message. */
export function shape(part: ParsedPart): string {
  const subtype = part.type.split('/')[1];
  return part.parts === undefined ? subtype : `${subtype}(${part.parts.map(shape).join(', ')})`;
}

export interface ZipFile {
  name: string;
  size: number;
  /** Year, month (1-12), day, hour, minute, second, as stored. */
  modified: number[];
  compressed: boolean;
}

/** Extracts a ZIP with Python's zipfile, which also checks every CRC; returns its entries and their contents. */
export async function unzip(zip: Blob): Promise<{ files: ZipFile[]; read(name: string): Uint8Array<ArrayBuffer> }> {
  const path = await saveScratch(`oracle-${process.pid}-${scratchFiles++}.zip`, zip);
  const folder = `${path}.out`;
  rmSync(folder, { recursive: true, force: true });
  const files = JSON.parse(output(venvPython, [fileOracle, 'unzip', path, folder])) as ZipFile[];
  const contents = new Map(files.map((file) => [file.name, new Uint8Array(readFileSync(join(folder, file.name)))]));
  rmSync(path);
  rmSync(folder, { recursive: true, force: true });
  return {
    files,
    read: (name) => {
      const content = contents.get(name);
      if (content === undefined) throw new Error(`No ${name} in the ZIP`);
      return content;
    },
  };
}

export interface SheetCell {
  /** Dates come as ISO 8601 text without a zone. */
  value: string | number | boolean | null;
  /** openpyxl's data type: s text, n number, d date, b boolean. */
  type: string;
}

/** The first sheet of a workbook as openpyxl reads it. */
export async function readXlsx(xlsx: Blob | Uint8Array): Promise<{ name: string; rows: SheetCell[][] }> {
  const path = await saveScratch(`oracle-${process.pid}-${scratchFiles++}.xlsx`, xlsx);
  const sheet = JSON.parse(output(venvPython, [fileOracle, 'xlsx', path])) as { name: string; rows: SheetCell[][] };
  rmSync(path);
  return sheet;
}

/** A CSV file as Python's csv module reads it. */
export async function readCsv(csv: Blob | Uint8Array): Promise<string[][]> {
  const path = await saveScratch(`oracle-${process.pid}-${scratchFiles++}.csv`, csv);
  const rows = JSON.parse(output(venvPython, [fileOracle, 'csv', path])) as string[][];
  rmSync(path);
  return rows;
}

export interface PdfFacts {
  /** qpdf --check found the file's structure sound. */
  sound: boolean;
  checkOutput: string;
  pages: number;
  /** "595.28 x 841.89 pts (A4)". */
  pageSize: string;
  title: string;
  author: string;
  /** Text as pdftotext extracts it, pages separated by form feeds. */
  text: string;
  /** Each word with its box, as `pdftotext -bbox` reports them, page by page. */
  words: { page: number; text: string; xMin: number; xMax: number; yMin: number; yMax: number }[];
  fonts: { name: string; type: string; embedded: boolean; subset: boolean; unicode: boolean }[];
  /** Page count and text as pypdf, a second independent reader, sees them. */
  pypdf: { pages: number; text: string };
}

/** Everything the PDF tools say about a file. */
export async function inspectPdf(pdf: Blob | Uint8Array): Promise<PdfFacts> {
  const path = await saveScratch(`oracle-${process.pid}-${scratchFiles++}.pdf`, pdf);
  const check = spawnSync('qpdf', ['--check', path], { encoding: 'utf8' });
  const info = output('pdfinfo', [path]);
  const field = (label: string): string => new RegExp(`^${label}:[ \\t]*(.*)$`, 'm').exec(info)?.[1] ?? '';
  const fonts = output('pdffonts', [path])
    .split('\n')
    .slice(2)
    .filter((line) => line.trim() !== '')
    .map((line) => {
      const match = /^(\S+)\s+(.+?)\s+(\S+)\s+(yes|no)\s+(yes|no)\s+(yes|no)\s+\d+\s+\d+$/.exec(line);
      if (match === null) throw new Error(`Unexpected pdffonts line: ${line}`);
      return { name: match[1], type: match[2], embedded: match[4] === 'yes', subset: match[5] === 'yes', unicode: match[6] === 'yes' };
    });
  const words: PdfFacts['words'] = [];
  let page = 0;
  for (const line of output('pdftotext', ['-bbox', path, '-']).split('\n')) {
    if (line.includes('<page ')) page++;
    const word = /<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">(.*)<\/word>/.exec(line);
    if (word !== null) {
      const text = word[5].replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      words.push({ page, text, xMin: Number(word[1]), yMin: Number(word[2]), xMax: Number(word[3]), yMax: Number(word[4]) });
    }
  }
  const facts: PdfFacts = {
    sound: check.status === 0 && check.stdout.includes('No syntax or stream encoding errors found'),
    checkOutput: `${check.stdout}${check.stderr}`,
    pages: Number(field('Pages')),
    pageSize: field('Page size'),
    title: field('Title'),
    author: field('Author'),
    text: output('pdftotext', [path, '-']),
    words,
    fonts,
    pypdf: JSON.parse(output(venvPython, [fileOracle, 'pdf', path])) as PdfFacts['pypdf'],
  };
  rmSync(path);
  return facts;
}
