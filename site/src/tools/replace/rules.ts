import { ruleProblem } from '@odt/replace';
import type { Rule } from '@odt/replace';

/** A rule as the visitor edits it. `id` stays with its row while the rows around it come and go. */
export interface RuleDraft extends Rule {
  id: number;
}

/**
 * The most rules a list holds. Far above any real list of changes, and low enough that a whole
 * spreadsheet column pasted by mistake does not fill the page with fields.
 */
export const MAX_RULES = 1000;

let lastId = 0;

/** A rule with nothing typed and every switch off, unless `fields` say otherwise. */
export function newRule(fields: Partial<Rule> = {}): RuleDraft {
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

/** Why the engine cannot run a rule, or undefined when it can or has nothing to find. */
export function problemOf(rule: Rule): string | undefined {
  return rule.find === '' ? undefined : ruleProblem(rule);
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
    return { rules: [...before, { ...target, find }, ...after], leftOut: 0 };
  }

  const replacesAll = start === 0 && end === target.find.length;
  const room = MAX_RULES - drafts.length + (replacesAll ? 1 : 0);
  const taken = pasted.slice(0, Math.max(0, room));
  const filled = replacesAll ? { ...target, ...taken[0] } : target;
  const added = taken.slice(replacesAll ? 1 : 0).map((rule) => newRule(rule));
  return { rules: [...before, filled, ...added, ...after], leftOut: pasted.length - taken.length };
}
