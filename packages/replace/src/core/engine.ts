import { createScanner, decodeXml } from '@odt/xml';
import type { ApplyResult, EngineOptions, FileReport, Rule } from '../types';
import type { EnginePlanners, FormatPlan } from './contract';
import { damaged, partUnreadable, partWithDoctype, tooManyMatches } from './issues';
import { compileRules } from './matcher';
import { openPackage } from './package';
import { TooManyMatches, createFileSession } from './session';

const NOTHING_EXCLUDED: ReadonlySet<number> = new Set();

/**
 * Finds every match of `rules` in one file without changing anything. Rejects with RuleError when
 * a rule is not a valid regular expression; whatever is wrong with the file comes back as issues.
 */
export async function scanFile(
  planners: EnginePlanners,
  file: Blob,
  fileName: string,
  rules: readonly Rule[],
  options: EngineOptions,
): Promise<FileReport> {
  const { kind, matches, issues } = await processFile(planners, file, fileName, rules, options, () => false);
  return { kind, matches, issues };
}

/**
 * Writes the matches of `rules` into a copy of the file, leaving out the ones whose ids, as
 * scanFile reported them, are in `excluded`.
 */
export async function applyToFile(
  planners: EnginePlanners,
  file: Blob,
  fileName: string,
  rules: readonly Rule[],
  options: EngineOptions,
  excluded: ReadonlySet<number> = NOTHING_EXCLUDED,
): Promise<ApplyResult> {
  return processFile(planners, file, fileName, rules, options, (id) => !excluded.has(id));
}

async function processFile(
  planners: EnginePlanners,
  file: Blob,
  fileName: string,
  rules: readonly Rule[],
  options: EngineOptions,
  included: (id: number) => boolean,
): Promise<ApplyResult> {
  const compiled = compileRules(rules, options);
  const { pkg, kind, issues } = await openPackage(file, fileName);
  const result: ApplyResult = { kind, matches: [], issues, output: null, applied: 0 };
  if (pkg === null) return result;

  let plans: FormatPlan[];
  try {
    plans = [await planners[kind](pkg, options), await planners.common(pkg, options)];
  } catch {
    issues.push(damaged(kind));
    return result;
  }
  for (const plan of plans) issues.push(...plan.issues);

  const session = createFileSession(compiled, options, included);
  const changes = new Map<string, Uint8Array>();
  const withDoctype = new Set<string>();
  /**
   * The entry of a part and its source as it stands: a part that has already been edited is read
   * as that edit left it. Undefined for a part that declares a document type, which stays as it
   * is and is reported once: text that refers to an entity declared there would be written back
   * as the literal reference. Office itself never writes a DOCTYPE.
   */
  const current = async (part: string): Promise<{ name: string; src: string } | undefined> => {
    const name = pkg.entryName(part);
    const edited = name === undefined ? undefined : changes.get(name);
    const src = edited === undefined ? await pkg.xml(part) : decodeXml(edited).text;
    if (name === undefined || src === undefined) throw new Error(`The package has no part ${part}.`);
    if (!declaresDocumentType(src)) return { name, src };
    if (!withDoctype.has(name)) issues.push(partWithDoctype(part, kind));
    withDoctype.add(name);
    return undefined;
  };

  for (const job of plans.flatMap((plan) => plan.jobs)) {
    try {
      const found = await current(job.part);
      if (found === undefined) continue;
      const { name, src } = found;
      const part = session.open(name, src);
      job.run(part);
      const done = part.finish();
      // Encoded before anything is counted, so that a part that fails here too counts for nothing.
      if (done.src !== src) changes.set(name, pkg.encode(name, done.src));
      for (const match of done.matches) result.matches.push(match);
      for (const issue of done.issues) issues.push(issue);
      result.applied += done.applied;
    } catch (error) {
      if (error instanceof TooManyMatches) {
        // The file as a whole is left alone: half a list of matches is no basis for changing it.
        return { kind, matches: [], issues: [...issues, tooManyMatches()], output: null, applied: 0 };
      }
      // Whatever went wrong, the part is as it was: nothing of it is reported or written.
      issues.push(partUnreadable(job.part, kind));
    }
  }

  if (result.applied > 0) {
    for (const { part, rewrite } of plans.flatMap((plan) => plan.finish?.() ?? [])) {
      try {
        const found = await current(part);
        if (found === undefined) continue;
        const rewritten = rewrite(found.src);
        if (rewritten !== found.src) changes.set(found.name, pkg.encode(found.name, rewritten));
      } catch {
        issues.push(partUnreadable(part, kind));
      }
    }
  }

  if (changes.size > 0) {
    try {
      const output = await pkg.archive.rewrite(changes);
      result.output = output.type === file.type ? output : output.slice(0, output.size, file.type);
    } catch {
      // An entry no job touched could not be carried over, so nothing was written after all.
      issues.push(damaged(kind));
      result.applied = 0;
    }
  }
  return result;
}

/** Whether a part's source has a DOCTYPE ahead of its root element. */
function declaresDocumentType(src: string): boolean {
  const scanner = createScanner(src);
  while (scanner.next()) {
    if (scanner.kind === 'doctype') return true;
    if (scanner.kind === 'open' || scanner.kind === 'empty') return false;
  }
  return false;
}
