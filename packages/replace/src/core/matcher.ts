import type { EngineOptions, Rule } from '../types';

/** Stands in a scope's text for something no match may cross. */
export const BOUNDARY = '\uFFFC';

/**
 * Thrown by compileRules for a rule the engine cannot use. The message is a sentence to show
 * beside the rule; which rule it is, is in `rule`.
 */
export class RuleError extends Error {
  readonly code = 'invalid-regex';
  /** Index of the rule in the rules array. */
  readonly rule: number;

  constructor(rule: number, pattern: string, cause: unknown) {
    super(`"${pattern}" is not a valid regular expression.`, { cause });
    this.name = 'RuleError';
    this.rule = rule;
  }
}

/** One accepted match in a scope's text. */
export interface TextMatch {
  start: number;
  end: number;
  /** Index of the rule in the array given to compileRules. */
  rule: number;
  /** What to write in its place, after group expansion and case and quote adaptation. */
  replacement: string;
}

interface CompiledRule {
  index: number;
  /** Global, so that lastIndex says where the next search starts. */
  pattern: RegExp;
  replacement(match: RegExpExecArray): string;
}

/** Rules prepared for matching. Make one with compileRules and pass it to findMatches. */
export interface CompiledRules {
  readonly rules: readonly CompiledRule[];
}

/**
 * A letter, a digit or an underscore. Combining marks count as part of their letter: without them
 * a word in Devanagari or Thai, or a decomposed "é", would end in the middle.
 */
const WORD_CHAR = '[\\p{L}\\p{M}\\p{N}_]';
const IS_WORD_CHAR = new RegExp(`^${WORD_CHAR}$`, 'u');
const NOT_AFTER_WORD = `(?<!${WORD_CHAR})`;
const NOT_BEFORE_WORD = `(?!${WORD_CHAR})`;

/** The characters a Unicode-mode pattern reads as syntax. */
const SYNTAX = /[\\^$.*+?()[\]{}|]/;

/** Characters that look the same on the page. With looseTypography each finds the others in its row. */
const LOOKALIKES = [
  // A line break inside a paragraph counts as a space: a title broken by hand across two lines is
  // still the phrase the visitor typed. A tab does not, because a tab usually separates columns.
  ' \u00A0\u2007\u202F\n\u000B',
  "'\u2018\u2019",
  '"\u201C\u201D',
  '-\u2010\u2011\u2013',
];

/** A piece of a replacement template: literal text, a numbered group (0 is the whole match) or a named one. */
type TemplatePart = string | number | { name: string };

/**
 * Prepares rules for findMatches. Rules with an empty `find` are left out; the others keep their
 * index in `rules`. Throws RuleError for a regular expression that does not compile.
 */
export function compileRules(rules: readonly Rule[], options: EngineOptions): CompiledRules {
  const compiled: CompiledRule[] = [];
  rules.forEach((rule, index) => {
    if (rule.find === '') return;
    compiled.push(rule.regex ? regexRule(rule, index) : literalRule(rule, index, options));
  });
  return { rules: compiled };
}

/**
 * Finds every rule's matches in `text` at once, so no rule ever sees another's output. The result
 * is in text order and never overlaps: where candidates compete the earliest start wins, then the
 * longest, then the lowest rule index.
 */
export function findMatches(compiled: CompiledRules, text: string): TextMatch[] {
  const matches: TextMatch[] = [];
  const { rules } = compiled;
  if (rules.length === 0) return matches;
  // Each stretch between boundaries is searched as a text of its own, so that neither a match nor
  // a lookaround can reach across one.
  let from = 0;
  for (let wall = text.indexOf(BOUNDARY); wall >= 0; wall = text.indexOf(BOUNDARY, from)) {
    scan(rules, text.slice(from, wall), from, matches);
    from = wall + 1;
  }
  scan(rules, from === 0 ? text : text.slice(from), from, matches);
  return matches;
}

function scan(rules: readonly CompiledRule[], text: string, offset: number, matches: TextMatch[]): void {
  if (text === '') return;
  const candidates = rules.map((rule) => search(rule.pattern, text, 0));
  for (;;) {
    let best: RegExpExecArray | null = null;
    let winner = 0;
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (candidate === null) continue;
      if (
        best === null ||
        candidate.index < best.index ||
        (candidate.index === best.index && candidate[0].length > best[0].length)
      ) {
        best = candidate;
        winner = i;
      }
    }
    if (best === null) return;
    const end = best.index + best[0].length;
    matches.push({
      start: offset + best.index,
      end: offset + end,
      rule: rules[winner].index,
      replacement: rules[winner].replacement(best),
    });
    for (let i = 0; i < candidates.length; i++) {
      const candidate = candidates[i];
      if (candidate !== null && candidate.index < end) candidates[i] = search(rules[i].pattern, text, end);
    }
  }
}

/** The pattern's first non-empty match at or after `from`. */
function search(pattern: RegExp, text: string, from: number): RegExpExecArray | null {
  pattern.lastIndex = from;
  for (;;) {
    const match = pattern.exec(text);
    if (match === null || match[0] !== '') return match;
    // An empty match is skipped by one whole code point, as String.prototype.replace does.
    pattern.lastIndex = match.index + ((text.codePointAt(match.index) ?? 0) > 0xffff ? 2 : 1);
  }
}

function literalRule(rule: Rule, index: number, options: EngineOptions): CompiledRule {
  const { replace } = rule;
  const chars = Array.from(rule.find);
  const source =
    (rule.wholeWord && IS_WORD_CHAR.test(chars[0]) ? NOT_AFTER_WORD : '') +
    chars.map((char) => literalChar(char, options.looseTypography)).join('') +
    (rule.wholeWord && IS_WORD_CHAR.test(chars[chars.length - 1]) ? NOT_BEFORE_WORD : '');
  // "ACME" typed in capitals asks for exactly that; only a find in mixed case follows a shouted match.
  const followCaps = options.keepAllCaps && !rule.matchCase && !isAllCaps(rule.find);
  return {
    index,
    pattern: new RegExp(source, rule.matchCase ? 'gu' : 'giu'),
    replacement(match) {
      const text = foundCurlyQuote(match) ? curlQuotes(replace) : replace;
      return followCaps && isAllCaps(match[0]) ? text.toUpperCase() : text;
    },
  };
}

function literalChar(char: string, loose: boolean): string {
  const family = loose ? LOOKALIKES.find((members) => members.includes(char)) : undefined;
  if (family === undefined) return SYNTAX.test(char) ? `\\${char}` : char;
  const escapes = Array.from(family, (member) => `\\u${member.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const set = `[${escapes.join('')}]`;
  // A typed straight quote is captured, so that the replacement can follow the quote it finds.
  return char === "'" || char === '"' ? `(${set})` : set;
}

/** Whether a literal rule's match has a curly quote where a straight one was typed. */
function foundCurlyQuote(match: RegExpExecArray): boolean {
  for (let group = 1; group < match.length; group++) {
    if (match[group] !== "'" && match[group] !== '"') return true;
  }
  return false;
}

/** Writes straight quotes the way text with curly quotes has them. */
function curlQuotes(text: string): string {
  return text
    .replace(/'/g, '\u2019')
    .replace(/(^|[\s\p{Ps}])"/gu, '$1\u201C')
    .replace(/"/g, '\u201D');
}

/**
 * True for text written in capitals: no lower-case letter, and at least two capitals. One capital
 * on its own is an initial or the word "I", which says nothing about how its replacement is cased.
 */
function isAllCaps(text: string): boolean {
  if (text !== text.toUpperCase()) return false;
  let capitals = 0;
  for (const char of text) {
    if (char !== char.toLowerCase()) capitals += 1;
    if (capitals === 2) return true;
  }
  return false;
}

function regexRule(rule: Rule, index: number): CompiledRule {
  const flags = rule.matchCase ? 'gu' : 'giu';
  let probe: RegExpExecArray | null;
  try {
    // Checked on its own first: inside the groups below, "a)(b" would become a valid pattern.
    new RegExp(rule.find, flags);
    // The empty alternative always matches, which shows the pattern's groups without a real match.
    probe = new RegExp(`(?:${rule.find})|`, flags).exec('');
  } catch (cause) {
    throw new RuleError(index, rule.find, cause);
  }
  const template = parseTemplate(
    rule.replace,
    probe === null ? 0 : probe.length - 1,
    probe?.groups !== undefined,
  );
  // The lookarounds, rather than a check after the fact, let the pattern backtrack to a whole word.
  const source = rule.wholeWord ? `${NOT_AFTER_WORD}(?:${rule.find})${NOT_BEFORE_WORD}` : rule.find;
  return {
    index,
    pattern: new RegExp(source, flags),
    replacement: (match) => expand(template, match),
  };
}

/**
 * Splits a replacement template the way String.prototype.replace reads it (ECMA-262
 * GetSubstitution), for $$, $&, $1 to $99 and $<name>. `groups` is the pattern's number of capture
 * groups and `named` whether any of them has a name; both decide what counts as a reference.
 */
function parseTemplate(template: string, groups: number, named: boolean): TemplatePart[] {
  const parts: TemplatePart[] = [];
  let literal = '';
  const reference = (part: number | { name: string }): void => {
    if (literal !== '') parts.push(literal);
    literal = '';
    parts.push(part);
  };
  let i = 0;
  while (i < template.length) {
    const next = template.charAt(i + 1);
    if (template[i] !== '$' || next === '') {
      literal += template[i];
      i += 1;
    } else if (next === '$') {
      literal += '$';
      i += 2;
    } else if (next === '&') {
      reference(0);
      i += 2;
    } else if (next === '<' && named) {
      const close = template.indexOf('>', i + 2);
      if (close < 0) {
        literal += '$<';
        i += 2;
      } else {
        reference({ name: template.slice(i + 2, close) });
        i = close + 1;
      }
    } else if (isDigit(next)) {
      // "$12" is group 12 when the pattern has one, and group 1 followed by a "2" when it has not.
      let group = Number(next);
      let length = 2;
      const second = template.charAt(i + 2);
      if (isDigit(second) && group * 10 + Number(second) <= groups) {
        group = group * 10 + Number(second);
        length = 3;
      }
      if (group >= 1 && group <= groups) reference(group);
      else literal += template.slice(i, i + length);
      i += length;
    } else {
      literal += '$';
      i += 1;
    }
  }
  if (literal !== '') parts.push(literal);
  return parts;
}

/** `char` is one character, or '' past the end of the template. */
function isDigit(char: string): boolean {
  return char >= '0' && char <= '9';
}

function expand(template: readonly TemplatePart[], match: RegExpExecArray): string {
  let text = '';
  for (const part of template) {
    if (typeof part === 'string') text += part;
    else if (typeof part === 'number') text += match[part] ?? '';
    else text += match.groups?.[part.name] ?? '';
  }
  return text;
}
