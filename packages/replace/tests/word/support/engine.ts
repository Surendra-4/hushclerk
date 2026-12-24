import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openZip } from '@odt/zip';
import type { EnginePlanners, FormatPlanner } from '../../../src/core/contract';
import { applyToFile, scanFile } from '../../../src/core/engine';
import { powerpointPlanner } from '../../../src/powerpoint';
import type { ApplyResult, EngineOptions, FileReport, Match, Rule } from '../../../src/types';
import { wordPlanner } from '../../../src/word';

const nothing: FormatPlanner = async () => ({ jobs: [], issues: [] });

/** The engine with the Word and PowerPoint planners only: what these tests are about. */
export const planners: EnginePlanners = {
  word: wordPlanner,
  powerpoint: powerpointPlanner,
  excel: nothing,
  common: nothing,
};

export const DEFAULTS: EngineOptions = {
  keepAllCaps: false,
  looseTypography: false,
  notesAndComments: true,
  documentProperties: false,
  linkTargets: false,
};

/** A case-sensitive literal rule, unless `flags` say otherwise. */
export function rule(find: string, replace: string, flags: Partial<Rule> = {}): Rule {
  return { find, replace, matchCase: true, wholeWord: false, regex: false, ...flags };
}

export const ACME = rule('Acme Pvt Ltd', 'Nova Technologies');
/** The phrase the fixtures interrupt with things no match may cross. */
export const GLOBEX = rule('Globex Corporation', 'Initech Corporation');

/** Path of a fixture given as 'word/split-runs.docx'. */
export function fixturePath(name: string): string {
  return fileURLToPath(new URL(`../../fixtures/${name}`, import.meta.url));
}

export async function fixture(name: string): Promise<Blob> {
  return new Blob([await readFile(fixturePath(name))]);
}

export async function scan(
  name: string,
  rules: readonly Rule[],
  options: Partial<EngineOptions> = {},
): Promise<FileReport> {
  return scanFile(planners, await fixture(name), basename(name), rules, { ...DEFAULTS, ...options });
}

export async function apply(
  name: string,
  rules: readonly Rule[],
  options: Partial<EngineOptions> = {},
): Promise<ApplyResult> {
  return applyToFile(planners, await fixture(name), basename(name), rules, { ...DEFAULTS, ...options });
}

/** A match with its surroundings on one line: 'Write to [Acme Pvt Ltd] for a quote.' */
export function inContext(match: Match): string {
  return `${match.before}[${match.found}]${match.after}`;
}

/** A fixture with some of its parts replaced by other content, to see what a damaged file leads to. */
export async function fixtureWith(name: string, parts: Record<string, string>): Promise<Blob> {
  const archive = await openZip(await fixture(name));
  const encoder = new TextEncoder();
  return archive.rewrite(new Map(Object.entries(parts).map(([part, content]) => [part, encoder.encode(content)])));
}

/**
 * A fixture in which one entry of the zip no longer reads back: a byte of its stored data is
 * flipped, so that it fails to inflate or fails its checksum. Unlike a part that is merely not
 * well-formed, such a part cannot even be handed to a walker.
 */
export async function fixtureWithCorruptEntry(name: string, part: string): Promise<Blob> {
  const bytes = new Uint8Array(await (await fixture(name)).arrayBuffer());
  const view = new DataView(bytes.buffer);
  const wanted = new TextEncoder().encode(part);
  for (let at = 0; at + 30 + wanted.length < bytes.length; at++) {
    // A local file header: its signature, then the name length at 26, the extra length at 28, the name at 30.
    if (view.getUint32(at, true) !== 0x04034b50 || view.getUint16(at + 26, true) !== wanted.length) continue;
    if (!wanted.every((byte, index) => bytes[at + 30 + index] === byte)) continue;
    const data = at + 30 + wanted.length + view.getUint16(at + 28, true);
    bytes[data + 8] ^= 0xff;
    return new Blob([bytes]);
  }
  throw new Error(`${name} has no entry ${part}.`);
}

/** The source of one part of a file the engine wrote. */
export async function readPart(file: Blob | null, part: string): Promise<string> {
  if (file === null) throw new Error('The engine wrote no file.');
  return new TextDecoder().decode(await (await openZip(file)).read(part));
}
