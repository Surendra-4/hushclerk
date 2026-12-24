/**
 * @odt/replace: find and replace across Word, PowerPoint and Excel files without disturbing their
 * formatting.
 *
 * `scan` lists every match in one file and changes nothing. `apply` writes the matches a visitor
 * kept and returns the rewritten file. Both read the file from a Blob, so they run in a Web Worker
 * on the visitor's own machine, and neither touches the network.
 */
import { commonPlanner } from './common';
import type { EnginePlanners } from './core/contract';
import { applyToFile, scanFile } from './core/engine';
import { compileRules, RuleError } from './core/matcher';
import { excelPlanner } from './excel';
import { powerpointPlanner } from './powerpoint';
import type { ApplyResult, EngineOptions, FileReport, Rule } from './types';
import { wordPlanner } from './word';

export type * from './types';
export { legacyFormatIssue } from './core/package';
export { RuleError };

const planners: EnginePlanners = {
  word: wordPlanner,
  powerpoint: powerpointPlanner,
  excel: excelPlanner,
  common: commonPlanner,
};

/** What a visitor gets without changing a setting. */
export const defaultOptions: EngineOptions = {
  keepAllCaps: true,
  looseTypography: true,
  notesAndComments: true,
  documentProperties: true,
  linkTargets: false,
};

/** Every match of `rules` in one file. Rejects with RuleError when a rule is not a valid pattern. */
export function scan(
  file: Blob,
  fileName: string,
  rules: readonly Rule[],
  options: EngineOptions = defaultOptions,
): Promise<FileReport> {
  return scanFile(planners, file, fileName, rules, options);
}

/**
 * The file with its matches replaced, leaving out the ones whose ids, as `scan` reported them, are
 * in `excluded`. The same file, rules and options always give the same ids.
 */
export function apply(
  file: Blob,
  fileName: string,
  rules: readonly Rule[],
  options: EngineOptions = defaultOptions,
  excluded?: ReadonlySet<number>,
): Promise<ApplyResult> {
  return applyToFile(planners, file, fileName, rules, options, excluded);
}

/** Why a rule cannot be used, or undefined when it can, so a form can flag a pattern as it is typed. */
export function ruleProblem(rule: Rule): string | undefined {
  try {
    compileRules([rule], defaultOptions);
    return undefined;
  } catch (error) {
    if (error instanceof RuleError) return error.message;
    throw error;
  }
}
