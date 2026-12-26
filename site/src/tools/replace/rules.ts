import { ruleProblem } from '@odt/replace';
import type { Rule } from '@odt/replace';

/** A rule as the visitor edits it. `id` stays with its row while the rows around it come and go. */
export interface RuleDraft extends Rule {
  id: number;
  /**
   * True for one that came with the sample files, until the visitor changes its words. It is not
   * theirs: it goes when the sample files do, and is not kept for the next visit.
   */
  fromSample?: true;
}

/**
 * The most rules a list holds. Far above any real list of changes, and low enough that a whole
 * spreadsheet column pasted by mistake does not fill the page with fields.
 */
export const MAX_RULES = 1000;

let lastId = 0;

/** A rule with nothing typed and every switch off, unless `fields` say otherwise. */
export function newRule(fields: Partial<Omit<RuleDraft, 'id'>> = {}): RuleDraft {
  lastId += 1;
  return { id: lastId, find: '', replace: '', matchCase: false, wholeWord: false, regex: false, ...fields };
}

/** Whether nothing has been typed into a rule. */
export function isBlank(rule: Rule): boolean {
  return rule.find === '' && rule.replace === '';
}

/** `rules` ending in a blank rule that is ready to be typed into, for as long as there is room for one. */
export function withSpareRule(rules: readonly RuleDraft[]): readonly RuleDraft[] {
  const last = rules.at(-1);
  if ((last !== undefined && isBlank(last)) || rules.length >= MAX_RULES) return rules;
  return [...rules, newRule()];
}

/**
 * `rule` after the visitor changed it. One that came with the sample files is theirs once they have
 * changed what it finds or puts in its place; a switch alone does not make it so.
 */
export function edited(rule: RuleDraft, change: Partial<Rule>): RuleDraft {
  const next = { ...rule, ...change };
  if (next.find !== rule.find || next.replace !== rule.replace) delete next.fromSample;
  return next;
}

/** The visitor's own rules: without those that came with the sample files. */
export function withoutSample(rules: readonly RuleDraft[]): readonly RuleDraft[] {
  return rules.filter(({ fromSample }) => !fromSample);
}

/** `rules` with the changes the sample files are for, unless there is anything in the list already. */
export function withSample(rules: readonly RuleDraft[], changes: readonly Partial<Rule>[]): readonly RuleDraft[] {
  if (!rules.every(isBlank)) return rules;
  return withSpareRule(changes.map((change) => newRule({ ...change, fromSample: true })));
}

/** Why the engine cannot run a rule, or undefined when it can or has nothing to find. */
export function problemOf(rule: Rule): string | undefined {
  const problem = rule.find === '' ? undefined : ruleProblem(rule);
  // "Pattern" is easily pressed by someone who never heard of a regular expression, and has the way out of it.
  return problem === undefined ? undefined : `${problem} Correct it, or switch off “Pattern” to find these words as they are.`;
}

export interface UsableRules {
  /** What to send to the engine: a match's `rule` is a position in this list. */
  rules: Rule[];
  /** The draft each of them came from, position for position. */
  ids: number[];
}

/** The rules the engine can run: those with something to find and no faulty pattern. */
export function usableRules(drafts: readonly RuleDraft[]): UsableRules {
  const usable: UsableRules = { rules: [], ids: [] };
  for (const { id, find, replace, matchCase, wholeWord, regex } of drafts) {
    const rule: Rule = { find, replace, matchCase, wholeWord, regex };
    if (find === '' || ruleProblem(rule) !== undefined) continue;
    usable.rules.push(rule);
    usable.ids.push(id);
  }
  return usable;
}

export interface PastedRule {
  find: string;
  replace: string;
}

/**
 * Reads a pasted list: one rule per line, and on each line a tab between what to find and what to
 * put in its place, which is how two columns copied from a spreadsheet arrive. Spaces around either
 * are dropped: at the end of a cell they are never meant, and a rule that finds "Acme " would
 * take the space after the name away with it. Lines with nothing to find are left out.
 */
export function rulesFromPaste(text: string): PastedRule[] {
  const rules: PastedRule[] = [];
  for (const line of text.split(/\r\n|\r|\n/)) {
    const [find = '', replace = ''] = line.split('\t').map((cell) => cell.trim());
    if (find !== '') rules.push({ find, replace });
  }
  return rules;
}

/** Whether pasted text is a list for `pasteIntoFind`, as opposed to a phrase the field takes as it is. */
export function isListPaste(text: string): boolean {
  return /[\t\r\n]/.test(text);
}

export interface PasteOutcome {
  rules: readonly RuleDraft[];
  /** Pasted lines that did not fit below MAX_RULES. */
  leftOut: number;
}

/**
 * The rules after `text` is pasted into the Find field of the rule at `index`, where [start, end)
 * of that field was selected.
 *
 * One phrase (a line copied with its line break) goes where the selection was. A list fills this
 * rule with its first line when the paste replaces everything in the field, keeping the rule's
 * switches, and becomes new rules below it otherwise, so that nothing already typed is lost.
 */
export function pasteIntoFind(
  drafts: readonly RuleDraft[],
  index: number,
  { start, end }: { start: number; end: number },
  text: string,
): PasteOutcome {
  const target = drafts[index];
  const pasted = rulesFromPaste(text);
  const [first] = pasted;
  if (target === undefined || first === undefined) return { rules: drafts, leftOut: 0 };

  const before = drafts.slice(0, index);
  const after = drafts.slice(index + 1);
  if (pasted.length === 1 && !text.includes('\t')) {
    const find = target.find.slice(0, start) + first.find + target.find.slice(end);
    return { rules: [...before, edited(target, { find }), ...after], leftOut: 0 };
  }

  const replacesAll = start === 0 && end === target.find.length;
  const room = MAX_RULES - drafts.length + (replacesAll ? 1 : 0);
  const taken = pasted.slice(0, Math.max(0, room));
  const filled = replacesAll ? edited(target, taken[0] ?? {}) : target;
  const added = taken.slice(replacesAll ? 1 : 0).map((rule) => newRule(rule));
  return { rules: [...before, filled, ...added, ...after], leftOut: pasted.length - taken.length };
}
