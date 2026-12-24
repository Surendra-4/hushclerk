import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createScanner } from '@odt/xml';
import { openZip } from '@odt/zip';
import { expect } from 'vitest';
import { commonPlanner } from '../../src/common';
import type { EnginePlanners, FormatPlanner } from '../../src/core/contract';
import { applyToFile, scanFile } from '../../src/core/engine';
import { excelPlanner } from '../../src/excel';
import type { ApplyResult, EngineOptions, FileReport, Match, Rule } from '../../src/types';

const FIXTURES = new URL('../fixtures/', import.meta.url);

const noJobs: FormatPlanner = async () => ({ jobs: [], issues: [] });

/** The planners under test. Word and PowerPoint files get the common jobs alone. */
const planners: EnginePlanners = {
  word: noJobs,
  powerpoint: noJobs,
  excel: excelPlanner,
  common: commonPlanner,
};

/** The rule most tests apply: a company is renamed. */
export const RENAME = rule('Acme Pvt Ltd', 'Nova Technologies');

export function rule(find: string, replace: string, flags: Partial<Rule> = {}): Rule {
  return { find, replace, matchCase: false, wholeWord: false, regex: false, ...flags };
}

function options(overrides: Partial<EngineOptions> = {}): EngineOptions {
  return {
    keepAllCaps: false,
    looseTypography: false,
    notesAndComments: true,
    documentProperties: true,
    linkTargets: true,
    ...overrides,
  };
}

/** A fixture file by its path under tests/fixtures, such as "excel/strings.xlsx". */
async function fixture(path: string): Promise<Blob> {
  return new Blob([await readFile(fileURLToPath(new URL(path, FIXTURES)))]);
}

/**
 * A copy of a fixture in which some parts are rewritten (a function of the part's XML), added (the
 * XML itself) or taken out (null): for the files no generator would write.
 */
export async function variant(
  path: string,
  edits: Record<string, string | ((xml: string) => string) | null>,
): Promise<Blob> {
  const archive = await openZip(await fixture(path));
  const changes = new Map<string, Uint8Array | null>();
  for (const [part, edit] of Object.entries(edits)) {
    const xml = typeof edit === 'function' ? edit(decode(await archive.read(part))) : edit;
    changes.set(part, xml === null ? null : new TextEncoder().encode(xml));
  }
  return archive.rewrite(changes);
}

/** A workbook part as Excel itself writes it: with a calcPr that does not ask for recalculation. */
export function withoutRecalculation(workbook: string): string {
  return workbook.replace(' fullCalcOnLoad="1"', '');
}

/** A workbook part with no calcPr at all. */
export function withoutCalcPr(workbook: string): string {
  return workbook.replace(/<(?:x:)?calcPr[^>]*\/>/, '');
}

/** Scans a fixture, named by its path under tests/fixtures, or a workbook made in the test. */
export async function scan(
  source: string | Blob,
  rules: Rule[],
  overrides: Partial<EngineOptions> = {},
): Promise<FileReport> {
  const { file, name } = await open(source);
  return scanFile(planners, file, name, rules, options(overrides));
}

async function open(source: string | Blob): Promise<{ file: Blob; name: string }> {
  return typeof source === 'string' ? { file: await fixture(source), name: source } : { file: source, name: 'made-in-test.xlsx' };
}

/** What applying rules to a fixture did, part by part. */
export interface Applied {
  result: ApplyResult;
  /** The output file; the input itself when nothing was changed. */
  output: Blob;
  /** XML source of every part of the input and of the output, by part name. */
  before: Map<string, string>;
  after: Map<string, string>;
  /** Names of the parts whose bytes differ, sorted. */
  changed: string[];
}

/**
 * Applies rules to a fixture, or to a workbook made in the test, and compares the output with the
 * input. Fails when the output has other parts than the input, or when a changed part differs in
 * anything but its text.
 */
export async function apply(
  source: string | Blob,
  rules: Rule[],
  overrides: Partial<EngineOptions> = {},
  excluded: readonly number[] = [],
): Promise<Applied> {
  const { file: input, name } = await open(source);
  const result = await applyToFile(planners, input, name, rules, options(overrides), new Set(excluded));
  const output = result.output ?? input;
  const before = await readParts(input);
  const after = await readParts(output);
  expect([...after.keys()]).toEqual([...before.keys()]);
  const changed: string[] = [];
  for (const [name, bytes] of before) {
    const edited = after.get(name);
    if (edited === undefined || sameBytes(bytes, edited)) continue;
    changed.push(name);
    expectSameMarkup(name, decode(bytes), decode(edited));
  }
  return { result, output, before: decodeAll(before), after: decodeAll(after), changed: changed.sort() };
}

/** Where each match is and what it turns into, one line per match, for comparing whole reports. */
export function summary(matches: readonly Match[]): string[] {
  return matches.map(
    (match) => `${match.where.kind} | ${match.where.label} | ${match.found} -> ${match.replacement} | x${match.occurrences}`,
  );
}

/** The messages of a report's issues with the given code. */
export function issueMessages(report: FileReport, code: string): string[] {
  return report.issues.filter((issue) => issue.code === code).map((issue) => issue.message);
}

async function readParts(file: Blob): Promise<Map<string, Uint8Array>> {
  const archive = await openZip(file);
  const parts = new Map<string, Uint8Array>();
  for (const entry of archive.entries) {
    if (!entry.isDirectory) parts.set(entry.name, await archive.read(entry));
  }
  return parts;
}

function decode(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function decodeAll(parts: Map<string, Uint8Array>): Map<string, string> {
  return new Map([...parts].map(([name, bytes]) => [name, decode(bytes)]));
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
}

/**
 * Fails unless two versions of a part have the same markup. Two differences are expected in a
 * spreadsheet string: a formatted run that lost all its text is gone, because Excel does not
 * accept a run of no characters, and so are phonetic guides whose text changed under them.
 */
function expectSameMarkup(part: string, before: string, after: string): void {
  const edited = markup(after);
  const kept: string[] = [];
  for (const token of markup(before)) {
    if (token === edited[kept.length] || !/^<(?:\w+:)?(?:r|rPh)[ >]/.test(token)) kept.push(token);
  }
  expect(kept, `markup of ${part}`).toEqual(edited);
}

/**
 * Everything in a part that an edit must leave alone: each tag, comment and instruction, without
 * the character data between them; a run (`r`) or a phonetic guide (`rPh`) counts as one piece
 * with all it holds. Three things are let through: xml:space, which is added where new text
 * begins or ends with a space; the Target of a relationship, the one attribute value that is
 * itself replaceable text; and a workbook's request to be recalculated when it is opened
 * (calcPr/@fullCalcOnLoad, with the calcPr itself where there was none), which is set once
 * anything has been written.
 */
function markup(src: string): string[] {
  const scanner = createScanner(src);
  const pieces: string[] = [];
  let run: { name: string; tokens: string[] } | undefined;
  while (scanner.next()) {
    const { kind, name } = scanner;
    if (kind === 'text' || kind === 'cdata') continue;
    let token = src.slice(scanner.start, scanner.end);
    if (kind === 'open' || kind === 'empty') {
      const calculation = /^(?:\w+:)?calcPr$/.test(name);
      const attrs = scanner
        .attrs()
        .filter((attr) => attr.name !== 'xml:space' && !(name === 'Relationship' && attr.name === 'Target'))
        .filter((attr) => !(calculation && attr.name === 'fullCalcOnLoad'))
        .map((attr) => `${attr.name}="${attr.value}"`);
      if (calculation && attrs.length === 0) continue;
      token = `<${[name, ...attrs].join(' ')}${kind === 'empty' ? '/' : ''}>`;
      if (kind === 'open' && run === undefined && /^(?:\w+:)?(?:r|rPh)$/.test(name)) run = { name, tokens: [] };
    }
    if (run === undefined) {
      pieces.push(token);
    } else {
      run.tokens.push(token);
      if (kind === 'close' && name === run.name) {
        pieces.push(run.tokens.join(''));
        run = undefined;
      }
    }
  }
  return pieces;
}
