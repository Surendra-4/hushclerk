import { readFile } from 'node:fs/promises';
import type { Rule } from '../../src/types';

/** A fixture of these tests, by its name under tests/fixtures/regress. */
export async function fixture(name: string): Promise<Blob> {
  return new Blob([await readFile(new URL(`../fixtures/regress/${name}`, import.meta.url))]);
}

/** A case-sensitive literal rule, unless `flags` say otherwise. */
export function rule(find: string, replace: string, flags: Partial<Rule> = {}): Rule {
  return { find, replace, matchCase: true, wholeWord: false, regex: false, ...flags };
}
