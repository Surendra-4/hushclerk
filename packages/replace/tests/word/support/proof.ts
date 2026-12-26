import { execFile, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createNsScanner, type XmlTokenKind } from '@odt/xml';
import { openZip } from '@odt/zip';
import { expect } from 'vitest';
import { canonicalNs, NS_WORD } from '../../../src/core/namespaces';
import type { ApplyResult, EngineOptions, Rule } from '../../../src/types';
import { apply, fixture, fixturePath } from './engine';

const run = promisify(execFile);
const SCRATCH = fileURLToPath(new URL('../../../.tmp/', import.meta.url));
const PYTHON = fileURLToPath(new URL('../../../../../.venv/bin/python', import.meta.url));
const READER = fileURLToPath(new URL('./read_text.py', import.meta.url));

/** How LibreOffice turns each kind of file into a PDF. Speaker notes are exported with their slides. */
const PDF_FILTERS: Readonly<Record<string, string>> = {
  '.docx': 'pdf',
  '.pptx': 'pdf:impress_pdf_Export:{"ExportNotesPages":{"type":"boolean","value":"true"}}',
};

/**
 * True where the programs that read the output are installed. Elsewhere `prove` still applies the scenarios,
 * but nothing has read them: `before`, `after` and `pdf` are empty, and a test that looks at one skips itself.
 */
export const readersInstalled =
  existsSync(PYTHON) && ['soffice', 'xmllint'].every((program) => spawnSync(program, ['--version']).error === undefined);

/** Several minutes: LibreOffice starts slowly on a busy machine. */
export const PROOF_TIMEOUT = 600_000;

export interface Scenario {
  /** The fixture, as 'word/split-runs.docx'. */
  fixture: string;
  rules: readonly Rule[];
  options?: Partial<EngineOptions>;
}

/** What an independent reader finds in a file: see read_text.py. */
export interface Reading {
  native: unknown;
  parts: Record<string, string[]>;
}

/** A scenario applied, with everything the proofs look at. */
export interface Proof {
  scenario: Scenario;
  result: ApplyResult;
  /** The parts of the fixture and of the output, by name. */
  input: Map<string, Uint8Array>;
  output: Map<string, Uint8Array>;
  before: Reading;
  after: Reading;
  /** The text of the PDF that LibreOffice makes of the output, with white space collapsed. */
  pdf: string;
}

/**
 * Applies each scenario and gathers the evidence about its output. Every XML part of every
 * output must pass xmllint, python-docx or python-pptx must open it, and LibreOffice must
 * convert it; a scenario that fails any of these rejects here. See `readersInstalled`.
 */
export async function prove<Name extends string>(scenarios: Record<Name, Scenario>): Promise<Record<Name, Proof>> {
  await mkdir(SCRATCH, { recursive: true });
  const work = await mkdtemp(join(SCRATCH, 'proof-'));
  try {
    const names = Object.keys(scenarios) as Name[];
    const applied = await Promise.all(
      names.map(async (name) => {
        const scenario = scenarios[name];
        const result = await apply(scenario.fixture, scenario.rules, scenario.options);
        if (result.output === null) throw new Error(`${name}: nothing was changed, so there is no output to prove.`);
        const file = join(work, `${name}${extname(scenario.fixture)}`);
        await writeFile(file, new Uint8Array(await result.output.arrayBuffer()));
        const input = await readParts(await fixture(scenario.fixture));
        const output = await readParts(result.output);
        return { name, scenario, result, file, input, output };
      }),
    );
    if (!readersInstalled) {
      const unread = { before: { native: null, parts: {} }, after: { native: null, parts: {} }, pdf: '' };
      return Object.fromEntries(
        applied.map(({ name, scenario, result, input, output }) => [name, { scenario, result, input, output, ...unread }]),
      ) as Record<Name, Proof>;
    }

    const files = applied.map(({ file }) => file);
    const fixtures = applied.map(({ scenario }) => fixturePath(scenario.fixture));
    const [readings, pdfs] = await Promise.all([
      readTexts([...fixtures, ...files]),
      pdfTexts(work, files),
      lintParts(work, applied),
    ]);

    const proofs = {} as Record<Name, Proof>;
    for (const [index, { name, scenario, result, file, input, output }] of applied.entries()) {
      const before = readings[fixtures[index]];
      const after = readings[file];
      const pdf = pdfs.get(file);
      if (before === undefined || after === undefined || pdf === undefined) throw new Error(`${name}: an oracle gave no result.`);
      proofs[name] = { scenario, result, input, output, before, after, pdf };
    }
    return proofs;
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/**
 * Proof by an independent reader: the output reads, paragraph by paragraph and part by part, as
 * the fixture with the rules applied. `expected` gives the reading wherever that is not so: text
 * the engine must leave alone.
 */
export function expectReplacedText(proof: Proof, expected: Record<string, string[]> = {}): void {
  const { before, after, scenario } = proof;
  expect(after.parts).toEqual({ ...replacedIn(before.parts, scenario.rules), ...expected });
}

/**
 * The same proof through python-docx or python-pptx: what the library's own API reads from the
 * output is what it read from the fixture, with the rules applied. Only for fixtures whose text
 * the library reads whole; `expected` gives the reading where the plain rule application is not it.
 */
export function expectLibraryText(proof: Proof, expected?: unknown): void {
  const { before, after, scenario } = proof;
  expect(after.native).not.toBeNull();
  expect(after.native).toEqual(expected ?? replacedIn(before.native, scenario.rules));
}

/** The source of a part of the output. */
export function outputPart(proof: Proof, part: string): string {
  const bytes = proof.output.get(part);
  if (bytes === undefined) throw new Error(`The output has no part ${part}.`);
  return decode(bytes);
}

/**
 * A reading with the rules applied the plain way, one after another, to every string in it:
 * what an independent reader should find once the engine has been over the file.
 */
export function replacedIn<T>(reading: T, rules: readonly Rule[]): T {
  const replaced = (value: unknown): unknown => {
    if (typeof value === 'string') return rules.reduce(replaceAll, value);
    if (Array.isArray(value)) return value.map(replaced);
    if (typeof value === 'object' && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, replaced(item)]));
    }
    return value;
  };
  return replaced(reading) as T;
}

function replaceAll(text: string, rule: Rule): string {
  const source = rule.regex ? rule.find : rule.find.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  const pattern = new RegExp(source, rule.matchCase ? 'gu' : 'giu');
  return rule.regex ? text.replace(pattern, rule.replace) : text.replace(pattern, () => rule.replace);
}

/**
 * Proof that nothing but text changed. A part without a match is byte for byte the fixture's. A
 * changed part differs only in character data, in an xml:space="preserve" added to a text
 * element, and in the single-character elements (a tab, a line break) that a match swallowed.
 * `echoes` names the parts that change without a match of their own, being cached copies of
 * text matched elsewhere.
 */
export function expectOnlyTextChanged(proof: Proof, echoes: readonly string[] = []): void {
  const { input, output, result } = proof;
  expect([...output.keys()]).toEqual([...input.keys()]);
  const matched = new Set(result.matches.map((match) => match.part));
  for (const [part, bytes] of input) {
    const written = output.get(part);
    if (written === undefined) throw new Error(`${part} is missing from the output.`);
    const changed = !sameBytes(bytes, written);
    expect(changed, part).toBe(matched.has(part) || echoes.includes(part));
    if (changed) expectSameMarkup(part, decode(bytes), decode(written));
  }
}

async function readParts(file: Blob): Promise<Map<string, Uint8Array>> {
  const archive = await openZip(file);
  const parts = new Map<string, Uint8Array>();
  for (const entry of archive.entries) {
    if (!entry.isDirectory) parts.set(entry.name, await archive.read(entry));
  }
  return parts;
}

async function lintParts(work: string, outputs: readonly { name: string; output: Map<string, Uint8Array> }[]): Promise<void> {
  const written: string[] = [];
  for (const { name, output } of outputs) {
    for (const [part, bytes] of output) {
      if (!/\.(xml|rels|vml)$/.test(part)) continue;
      const path = join(work, 'parts', name, part);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
      written.push(path);
    }
  }
  await run('xmllint', ['--noout', ...written]);
}

async function readTexts(files: readonly string[]): Promise<Record<string, Reading>> {
  const { stdout } = await run(PYTHON, [READER, ...files], { maxBuffer: 64 * 1024 * 1024 });
  return JSON.parse(stdout) as Record<string, Reading>;
}

async function pdfTexts(work: string, files: readonly string[]): Promise<Map<string, string>> {
  const out = join(work, 'pdf');
  // A profile of its own: LibreOffice instances that share one block each other.
  const profile = `-env:UserInstallation=file://${join(work, 'libreoffice')}`;
  const texts = new Map<string, string>();
  for (const [extension, filter] of Object.entries(PDF_FILTERS)) {
    const group = files.filter((file) => extname(file) === extension);
    if (group.length === 0) continue;
    await run('soffice', [profile, '--headless', '--convert-to', filter, '--outdir', out, ...group], {
      timeout: PROOF_TIMEOUT / 2,
    });
    for (const file of group) {
      const pdf = join(out, `${basename(file, extension)}.pdf`);
      const { stdout } = await run('pdftotext', ['-q', pdf, '-'], { maxBuffer: 64 * 1024 * 1024 });
      texts.set(file, stdout.replace(/\s+/g, ' ').trim());
    }
  }
  return texts;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

interface Token {
  src: string;
  kind: XmlTokenKind;
  depth: number;
  ns: string;
  local: string;
}

const TEXT_ELEMENTS: ReadonlySet<string> = new Set(['t', 'v', 'text']);
const CHARACTER_ELEMENTS: ReadonlySet<string> = new Set(['tab', 'br', 'cr', 'noBreakHyphen', 'softHyphen']);
const NS_EXTENDED_CHART = 'http://schemas.microsoft.com/office/drawing/2014/chartex';
const NS_VML = 'urn:schemas-microsoft-com:vml';

/** Whether the character data directly inside an element is text a rule may change. */
function holdsText(ns: string, local: string): boolean {
  // The newer charts keep a category name as the text of a point; the older ones wrap it in c:v.
  return TEXT_ELEMENTS.has(local) || (ns === NS_EXTENDED_CHART && local === 'pt');
}

/**
 * Every token of a part except its text: the character data of its text elements, and the value
 * of the one attribute that holds text, the string of old-style WordArt (v:textpath).
 */
function markup(xml: string): Token[] {
  const scanner = createNsScanner(xml);
  const tokens: Token[] = [];
  let inText = false;
  while (scanner.next()) {
    const { kind, ns, local } = scanner;
    if (inText && (kind === 'text' || kind === 'cdata')) continue;
    if (kind === 'open') inText = holdsText(ns, local);
    else if (kind === 'close' || kind === 'empty') inText = false;
    let src = xml.slice(scanner.start, scanner.end);
    if (ns === NS_VML && local === 'textpath' && kind !== 'close') {
      const text = scanner.attrs().find((attribute) => attribute.name === 'string');
      if (text !== undefined) src = xml.slice(scanner.start, text.start) + xml.slice(text.end, scanner.end);
    }
    tokens.push({ src, kind, depth: scanner.depth, ns, local });
  }
  return tokens;
}

function expectSameMarkup(part: string, before: string, after: string): void {
  const was = markup(before);
  const is = markup(after);
  let i = 0;
  let j = 0;
  while (i < was.length || j < is.length) {
    const old = was[i];
    const now = is[j];
    if (old !== undefined && now !== undefined && (now.src === old.src || now.src === withSpacePreserved(old))) {
      i += 1;
      j += 1;
    } else if (old !== undefined && old.kind !== 'close' && CHARACTER_ELEMENTS.has(old.local)) {
      i = endOfElement(was, i) + 1;
    } else {
      throw new Error(`${part}: the markup changed at ${old?.src ?? 'the end'}, which became ${now?.src ?? 'the end'}.`);
    }
  }
}

/** A w:t start tag as it reads once xml:space="preserve" is added. No other element may gain the attribute. */
function withSpacePreserved(token: Token): string | undefined {
  if (token.kind !== 'open' || token.local !== 't' || canonicalNs(token.ns) !== NS_WORD) return undefined;
  return token.src.replace(/^<[^\s/>]+/, '$& xml:space="preserve"');
}

/** Index of the token that ends the element starting at `start`. */
function endOfElement(tokens: readonly Token[], start: number): number {
  const { kind, depth } = tokens[start];
  if (kind === 'empty') return start;
  let end = start + 1;
  while (end < tokens.length && !(tokens[end].kind === 'close' && tokens[end].depth === depth)) end += 1;
  return end;
}
