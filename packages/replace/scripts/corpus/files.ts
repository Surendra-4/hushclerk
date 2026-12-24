import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { EngineOptions, Rule } from '../../src/types';

const PACKAGE_ROOT = resolve(fileURLToPath(new URL('../..', import.meta.url)));

/** Where fetch.sh puts the downloaded files. */
export const CORPUS_ROOT = join(PACKAGE_ROOT, 'corpus', 'real');

/** Every run writes its results to a folder of its own under this one. */
export const RUNS_ROOT = join(PACKAGE_ROOT, '.tmp', 'corpus');

const OFFICE_FILE = /\.(?:doc[xm]|dot[xm]|pp[ts][xm]|pot[xm]|xl[st][xm])$/i;

/** One file of the corpus. */
export interface CorpusFile {
  /** Path below the corpus root, with forward slashes. */
  path: string;
  /** Names the file's outputs: the same for the same path in every run. */
  key: string;
  bytes: number;
}

/** The corpus in a fixed order, so that two runs line up. */
export function listCorpus(): CorpusFile[] {
  const files: CorpusFile[] = [];
  const walk = (folder: string, prefix: string): void => {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const path = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(join(folder, entry.name), path);
      } else if (entry.isFile() && OFFICE_FILE.test(entry.name)) {
        const key = createHash('sha1').update(path).digest('hex').slice(0, 12);
        files.push({ path, key, bytes: statSync(join(folder, entry.name)).size });
      }
    }
  };
  walk(CORPUS_ROOT, '');
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** A set of rules with the options they run under. */
export interface RuleSet {
  options: EngineOptions;
  rules: Rule[];
}

/**
 * The fixed rules of the harness, shared with the Python checks through rules.json. `main` is the
 * set every check runs on; `alternate` flips each option and adds a deletion, a replacement outside
 * the Basic Multilingual Plane and markup characters written into link addresses.
 */
export function loadRuleSets(): { main: RuleSet; alternate: RuleSet } {
  const source = readFileSync(fileURLToPath(new URL('./rules.json', import.meta.url)), 'utf8');
  return JSON.parse(source) as { main: RuleSet; alternate: RuleSet };
}
