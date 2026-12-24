import { describe, expect, it } from 'vitest';
import { BOUNDARY, compileRules, findMatches, RuleError, type TextMatch } from '../../src/core/matcher';
import type { EngineOptions, Rule } from '../../src/types';
import { options, rule, seeded } from './helpers';

function find(text: string, rules: Rule[], overrides: Partial<EngineOptions> = {}): TextMatch[] {
  const engineOptions = options(overrides);
  return findMatches(compileRules(rules, engineOptions), text);
}

/** The matched texts, in order. */
function found(text: string, rules: Rule[], overrides: Partial<EngineOptions> = {}): string[] {
  return find(text, rules, overrides).map((match) => text.slice(match.start, match.end));
}

/** The replacements, in order. */
function replacements(text: string, rules: Rule[], overrides: Partial<EngineOptions> = {}): string[] {
  return find(text, rules, overrides).map((match) => match.replacement);
}

/** What the rules make of a plain string. */
function rewrite(text: string, rules: Rule[], overrides: Partial<EngineOptions> = {}): string {
  let out = '';
  let last = 0;
  for (const match of find(text, rules, overrides)) {
    out += text.slice(last, match.start) + match.replacement;
    last = match.end;
  }
  return out + text.slice(last);
}

function errorOf(run: () => unknown): unknown {
  try {
    run();
  } catch (error) {
    return error;
  }
  return undefined;
}

const REGEX = { regex: true };
const WORD = { wholeWord: true };
const EXACT = { matchCase: true };

describe('rules', () => {
  it('reports each occurrence with its range, rule and replacement', () => {
    expect(find('Acme and Acme', [rule('Acme', 'Nova')])).toEqual([
      { start: 0, end: 4, rule: 0, replacement: 'Nova' },
      { start: 9, end: 13, rule: 0, replacement: 'Nova' },
    ]);
    expect(find('nothing here', [rule('Acme', 'Nova')])).toEqual([]);
    expect(find('', [rule('Acme', 'Nova')])).toEqual([]);
    expect(find('Acme', [])).toEqual([]);
  });

  it('ignores a rule with an empty find and keeps the others at their own index', () => {
    const rules = [rule('', 'x'), rule('b', 'c'), rule('', 'y', REGEX), rule('a', 'd')];
    expect(find('ab', rules)).toEqual([
      { start: 0, end: 1, rule: 3, replacement: 'd' },
      { start: 1, end: 2, rule: 1, replacement: 'c' },
    ]);
  });

  it('throws RuleError naming the rule whose regular expression is invalid', () => {
    const error = errorOf(() => compileRules([rule('a', 'b'), rule('(', 'x', REGEX)], options()));
    expect(error).toBeInstanceOf(RuleError);
    expect(error).toMatchObject({ name: 'RuleError', code: 'invalid-regex', rule: 1 });
    expect(errorOf(() => compileRules([rule('(', 'x')], options()))).toBeUndefined();
  });

  it('rejects a pattern that only the whole-word wrapping would make valid', () => {
    for (const flags of [REGEX, { ...REGEX, ...WORD }]) {
      expect(errorOf(() => compileRules([rule('a)(b', 'x', flags)], options()))).toMatchObject({
        code: 'invalid-regex',
        rule: 0,
      });
    }
  });

  it('reads a literal find as text, not as a pattern', () => {
    const text = '1+1=2 (a.b) [x] {y} ^$ a\\b c|d what? *';
    for (const literal of ['1+1', '(a.b)', '[x]', '{y}', '^$', 'a\\b', 'c|d', 'what?', '*', '.']) {
      expect(found(text, [rule(literal, '')])).toContain(literal);
    }
    expect(found('axb', [rule('a.b', '')])).toEqual([]);
    expect(replacements('a', [rule('a', '$&$1$$')])).toEqual(['$&$1$$']);
  });
});

describe('competing rules', () => {
  it('searches only the original text, so two rules can swap words', () => {
    const rules = [rule('Alice', 'Bob'), rule('Bob', 'Alice')];
    expect(rewrite('Alice met Bob; Bob met Alice', rules)).toBe('Bob met Alice; Alice met Bob');
  });

  it('never feeds one rule the output of another', () => {
    expect(rewrite('aaa', [rule('a', 'b'), rule('b', 'c')])).toBe('bbb');
    expect(rewrite('ab', [rule('a', 'bb'), rule('bbb', 'x')])).toBe('bbb');
  });

  it('prefers the candidate that starts first', () => {
    expect(find('abc', [rule('bc', 'X'), rule('ab', 'Y')])).toEqual([
      { start: 0, end: 2, rule: 1, replacement: 'Y' },
    ]);
  });

  it('prefers the longest of the candidates that start together', () => {
    const rules = [rule('Acme', 'A'), rule('Acme Pvt Ltd', 'B'), rule('Acme Pvt', 'C')];
    expect(find('Acme Pvt Ltd', rules)).toEqual([{ start: 0, end: 12, rule: 1, replacement: 'B' }]);
    expect(replacements('Acme Pvt Ltd, Acme Pvt, Acme', rules)).toEqual(['B', 'C', 'A']);
  });

  it('prefers the lowest rule among candidates of the same range', () => {
    expect(find('Acme', [rule('acme', 'first'), rule('ACME', 'second')])).toEqual([
      { start: 0, end: 4, rule: 0, replacement: 'first' },
    ]);
    expect(replacements('Acme', [rule('A.me', 'pattern', REGEX), rule('Acme', 'text')])).toEqual(['pattern']);
  });

  it('lets a rule that lost search again from the end of the winner', () => {
    expect(find('abcbc', [rule('ab', '1'), rule('bc', '2')])).toEqual([
      { start: 0, end: 2, rule: 0, replacement: '1' },
      { start: 3, end: 5, rule: 1, replacement: '2' },
    ]);
    expect(find('ababa', [rule('aba', 'X')])).toEqual([{ start: 0, end: 3, rule: 0, replacement: 'X' }]);
    expect(found('aaaa', [rule('aaa', ''), rule('a', '')])).toEqual(['aaa', 'a']);
  });

  it('keeps a shorter candidate nested in a longer one for later text only', () => {
    expect(find('abcd bc', [rule('bc', 'in'), rule('abcd', 'out')])).toEqual([
      { start: 0, end: 4, rule: 1, replacement: 'out' },
      { start: 5, end: 7, rule: 0, replacement: 'in' },
    ]);
  });

  it('agrees with a naive search on random texts and rules', () => {
    const random = seeded(20261224);
    const pick = (alphabet: string): string => alphabet[Math.floor(random() * alphabet.length)];
    const word = (alphabet: string, max: number): string =>
      Array.from({ length: 1 + Math.floor(random() * max) }, () => pick(alphabet)).join('');
    for (let round = 0; round < 3000; round++) {
      const text = Array.from({ length: Math.floor(random() * 30) }, () => pick(`aab b${BOUNDARY}`)).join('');
      const finds = Array.from({ length: 1 + Math.floor(random() * 4) }, () => word('ab ', 3));
      const expected: Pick<TextMatch, 'start' | 'end' | 'rule'>[] = [];
      for (let from = 0; ; ) {
        let best: { start: number; end: number; rule: number } | undefined;
        for (let index = 0; index < finds.length; index++) {
          const start = text.indexOf(finds[index], from);
          const end = start + finds[index].length;
          if (start < 0) continue;
          if (best === undefined || start < best.start || (start === best.start && end > best.end)) {
            best = { start, end, rule: index };
          }
        }
        if (best === undefined) break;
        expected.push(best);
        from = best.end;
      }
      const rules = finds.map((literal) => rule(literal, '', EXACT));
      const actual = find(text, rules).map(({ start, end, rule: index }) => ({ start, end, rule: index }));
      expect(actual, `finds ${JSON.stringify(finds)} in ${JSON.stringify(text)}`).toEqual(expected);
    }
  });
});

describe('literal rules', () => {
  it('ignores case unless told to match it', () => {
    expect(found('acme Acme ACME aCmE', [rule('Acme', '')])).toEqual(['acme', 'Acme', 'ACME', 'aCmE']);
    expect(found('acme Acme ACME aCmE', [rule('Acme', '', EXACT)])).toEqual(['Acme']);
  });

  it('folds case beyond ASCII', () => {
    const pairs: [string, string][] = [
      ['école', 'ÉCOLE'],
      ['ÇA VA', 'ça va'],
      ['москва', 'МОСКВА'],
      ['straße', 'STRA\u1E9EE'],
      ['ΣΟΦΟΣ', 'σοφο\u03C2'],
      ['ǆ', 'Ǆ'],
      ['\u{10428}', '\u{10400}'],
    ];
    for (const [typed, stored] of pairs) {
      expect(found(`x ${stored} y`, [rule(typed, '')]), typed).toEqual([stored]);
      expect(found(`x ${stored} y`, [rule(typed, '', EXACT)]), typed).toEqual([]);
    }
  });

  const families = [
    [' ', '\u00A0', '\u2007', '\u202F'],
    ["'", '\u2018', '\u2019'],
    ['"', '\u201C', '\u201D'],
    ['-', '\u2010', '\u2011', '\u2013'],
  ];

  it('lets lookalike characters find each other in either direction with looseTypography', () => {
    for (const family of families) {
      for (const typed of family) {
        for (const stored of family) {
          const text = `a${stored}b`;
          expect(found(text, [rule(`a${typed}b`, '')], { looseTypography: true })).toEqual([text]);
          expect(found(text, [rule(`a${typed}b`, '', EXACT)], { looseTypography: true })).toEqual([text]);
          expect(found(text, [rule(`a${typed}b`, '')])).toEqual(typed === stored ? [text] : []);
        }
      }
    }
  });

  it('lets a typed space find a line break inside a paragraph, but not a tab', () => {
    const loose = { looseTypography: true };
    const renamed = rule('Acme Pvt Ltd', 'Nova Technologies');
    expect(found('Welcome to Acme\nPvt Ltd', [renamed], loose)).toEqual(['Acme\nPvt Ltd']);
    expect(found('Acme\u000BPvt Ltd', [renamed], loose)).toEqual(['Acme\u000BPvt Ltd']);
    expect(found('Acme\tPvt Ltd', [renamed], loose)).toEqual([]);
    expect(found('Acme\nPvt Ltd', [renamed])).toEqual([]);
  });

  it('keeps the lookalike families apart, and other characters out of them', () => {
    const loose = { looseTypography: true };
    expect(found('a\u2014b a\u2212b', [rule('a-b', '')], loose)).toEqual([]);
    expect(found('a\tb a\u2003b', [rule('a b', '')], loose)).toEqual([]);
    expect(found("a'b", [rule('a"b', '')], loose)).toEqual([]);
    expect(found('a\u2019b', [rule('a-b', '')], loose)).toEqual([]);
    expect(found('Acme\u00A0Pvt\u202FLtd \u2013 India', [rule('Acme Pvt Ltd - India', '')], loose)).toHaveLength(1);
  });
});

describe('whole word', () => {
  it('rejects a match that touches a letter, digit or underscore', () => {
    expect(find('cat concat cats cat', [rule('cat', '', WORD)]).map((match) => match.start)).toEqual([0, 16]);
    expect(found('cat1 _cat cat_ 2cat', [rule('cat', '', WORD)])).toEqual([]);
    expect(found('cat', [rule('cat', '', WORD)])).toEqual(['cat']);
  });

  it('accepts a match next to punctuation and space', () => {
    expect(found('(cat), "cat"; cat. cat-flap/cat\ncat', [rule('cat', '', WORD)])).toHaveLength(6);
  });

  it('counts letters of any script, and the marks that belong to them', () => {
    expect(found('café', [rule('caf', '', WORD)])).toEqual([]);
    expect(found('l\u2019été', [rule('été', '', WORD)])).toEqual(['été']);
    expect(found('котик, кот.', [rule('кот', '', WORD)])).toHaveLength(1);
    expect(find('राम और रामायण', [rule('राम', '', WORD)]).map((match) => match.start)).toEqual([0]);
    expect(found('cafe\u0301', [rule('cafe', '', WORD)])).toEqual([]);
  });

  it('tests only the sides where the find text ends in a word character', () => {
    expect(find('C++11 aC++ C++', [rule('C++', '', WORD)]).map((match) => match.start)).toEqual([0, 11]);
    expect(found('x(c)y', [rule('(c)', '', WORD)])).toEqual(['(c)']);
    expect(find('rate%s 5%sx', [rule('%s', '', WORD)]).map((match) => match.start)).toEqual([4]);
  });

  it('tests both ends of a regular expression match', () => {
    const numbers = rule('\\d+', '', { ...REGEX, ...WORD });
    expect(found('abc123 456 7x x8 9', [numbers])).toEqual(['456', '9']);
    expect(find('f(1) (2)', [rule('\\(\\d\\)', '', { ...REGEX, ...WORD })]).map((match) => match.start)).toEqual([5]);
    expect(found('f(1)', [rule('(1)', '', WORD)])).toEqual(['(1)']);
  });

  it('lets a regular expression backtrack to a whole word', () => {
    expect(found('foobar', [rule('foo|foobar', '', { ...REGEX, ...WORD })])).toEqual(['foobar']);
    expect(found('hello world', [rule('\\w+?', '', { ...REGEX, ...WORD })])).toEqual(['hello', 'world']);
  });
});

describe('regular expressions', () => {
  it('uses JavaScript syntax in Unicode mode', () => {
    expect(found('Élan vital', [rule('\\p{Lu}\\p{Ll}+', '', { ...REGEX, ...EXACT })])).toEqual(['Élan']);
    expect(find('a😀b', [rule('a.b', '', REGEX)])).toEqual([{ start: 0, end: 4, rule: 0, replacement: '' }]);
    expect(found('$100 100', [rule('(?<=\\$)\\d+', '', REGEX)])).toEqual(['100']);
  });

  it('ignores case unless told to match it', () => {
    expect(found('ACME1 acme2', [rule('acme\\d', '', REGEX)])).toEqual(['ACME1', 'acme2']);
    expect(found('ACME1 acme2', [rule('acme\\d', '', { ...REGEX, ...EXACT })])).toEqual(['acme2']);
  });

  it('expands $$, $& and numbered groups', () => {
    const swap = rule('(\\w+)@(\\w+)\\.com', '$2 at $1 [$&] $$', REGEX);
    expect(replacements('bob@acme.com', [swap])).toEqual(['acme at bob [bob@acme.com] $']);
    expect(replacements('b', [rule('(a)|(b)', '[$1|$2]', REGEX)])).toEqual(['[|b]']);
  });

  it('reads two-digit group numbers the way String.prototype.replace does', () => {
    const eleven = rule('(a)(b)(c)(d)(e)(f)(g)(h)(i)(j)(k)', '$11-$10-$1-$011', REGEX);
    expect(replacements('abcdefghijk', [eleven])).toEqual(['k-j-a-a1']);
    const template = '$10 $11 $2 $0 $01 $00';
    expect(replacements('a', [rule('(a)', template, REGEX)])).toEqual(['a'.replace(/(a)/, template)]);
    expect(replacements('a', [rule('(a)', template, REGEX)])).toEqual(['a0 a1 $2 $0 a $00']);
  });

  it('expands named groups only when the pattern has some', () => {
    const named = rule('(?<user>\\w+)@(?<host>\\w+)', '$<host>/$<user>/$<nobody>/$<open', REGEX);
    expect(replacements('bob@acme', [named])).toEqual(['acme/bob//$<open']);
    expect(replacements('a', [rule('(a)', '$<x>', REGEX)])).toEqual(['$<x>']);
  });

  it('expands random templates exactly as String.prototype.replace does', () => {
    const random = seeded(3);
    const pick = (from: readonly string[]): string => from[Math.floor(random() * from.length)];
    const tokens = ['$', '$$', '$&', '$1', '$2', '$3', '$9', '$10', '$11', '$12', '$01', '$00', '$0', '$<a>', '$<b>', '$<', '<', '>', 'x', '0', '1', ' '];
    const patterns = [
      'abc',
      '(a)(b)(c)',
      '(a)(x)?(c)?b',
      '(?<a>a)(?<b>b)c',
      '(?<a>a)(b)(x)?c',
      '(a)(b)(c)()()()()()()()()()',
      '(?<b>a)bc()()()()()()()()()()',
    ];
    for (let round = 0; round < 3000; round++) {
      const pattern = pick(patterns);
      const template = Array.from({ length: 1 + Math.floor(random() * 6) }, () => pick(tokens)).join('');
      const native = 'abc'.replace(new RegExp(pattern, 'u'), template);
      expect(rewrite('abc', [rule(pattern, template, { ...REGEX, ...EXACT })]), `${pattern} with ${template}`).toBe(native);
    }
  });

  it('does with one pattern what a global String.prototype.replace does, empty matches aside', () => {
    const random = seeded(5);
    const pick = (from: readonly string[]): string => from[Math.floor(random() * from.length)];
    const letters = ['a', 'a', 'b', 'B', ' ', '1', 'é', '😀', '\n'];
    const patterns = ['a+', '[ab]{2,3}', '(a)(b)?', '.', 'a|ab|abc', '\\p{L}+', '[^a]+', 'a(?=b)', '(?<=a)b', 'b.', '\\s\\S', '(?<x>b)a'];
    const templates = ['', 'X', '$&$&', '[$1|$2]', '$$', '$<x>!', ' $& '];
    for (let round = 0; round < 3000; round++) {
      const text = Array.from({ length: Math.floor(random() * 25) }, () => pick(letters)).join('');
      const pattern = pick(patterns);
      const template = pick(templates);
      const matchCase = random() < 0.5;
      const native = text.replace(new RegExp(pattern, matchCase ? 'gu' : 'giu'), template);
      const ours = rewrite(text, [rule(pattern, template, { regex: true, matchCase })]);
      expect(ours, `${pattern} with ${template} in ${JSON.stringify(text)}`).toBe(native);
    }
  });

  it('leaves every other dollar sign as it is', () => {
    expect(replacements('a', [rule('a', 'cost$ $x $', REGEX)])).toEqual(['cost$ $x $']);
    expect(replacements('xay', [rule('a', "$`|$'", REGEX)])).toEqual(["$`|$'"]);
  });

  it('never returns an empty match, and does not hang on a pattern that can match nothing', () => {
    expect(find('aaxa', [rule('x*', '-', REGEX)])).toEqual([{ start: 2, end: 3, rule: 0, replacement: '-' }]);
    expect(found('a12b3', [rule('\\d*', '', REGEX)])).toEqual(['12', '3']);
    for (const pattern of ['^', '$', '\\b', '(?=a)', 'a*?', '(?:)', '|a']) {
      expect(find('a cat a', [rule(pattern, 'x', REGEX)]), pattern).toEqual([]);
    }
    expect(find('😀😀', [rule('(?:)', 'x', REGEX)])).toEqual([]);
    expect(found('😀a😀', [rule('a?', '', REGEX)])).toEqual(['a']);
  });

  it('lets an empty-capable pattern compete with other rules', () => {
    expect(rewrite('aab', [rule('a*', 'A', REGEX), rule('b', 'B')])).toBe('AB');
  });
});

describe('boundaries', () => {
  it('never lets a match contain the boundary character', () => {
    expect(find(`Ac${BOUNDARY}me Acme`, [rule('Acme', 'Nova')])).toEqual([
      { start: 6, end: 10, rule: 0, replacement: 'Nova' },
    ]);
    expect(find(`Acme${BOUNDARY}Acme`, [rule('Acme', 'Nova')]).map((match) => match.start)).toEqual([0, 5]);
  });

  it('stops a greedy pattern at each boundary', () => {
    const text = `ab${BOUNDARY}cd${BOUNDARY}${BOUNDARY}e`;
    for (const pattern of ['[^]+', '[\\s\\S]+', '[^a]+|.+', '\\P{L}*\\p{L}+']) {
      const ranges = find(text, [rule(pattern, '', REGEX)]).map((match) => [match.start, match.end]);
      expect(ranges, pattern).toEqual([[0, 2], [3, 5], [7, 8]]);
    }
    expect(find(BOUNDARY, [rule('.', '', REGEX)])).toEqual([]);
  });

  it('treats each stretch between boundaries as a text of its own', () => {
    expect(found(`b${BOUNDARY}c`, [rule('(?<=b.?)c', '', REGEX)])).toEqual([]);
    expect(found(`b${BOUNDARY}c`, [rule('b(?=.?c)', '', REGEX)])).toEqual([]);
    expect(find(`b${BOUNDARY}c`, [rule('^c', '', REGEX)])).toEqual([{ start: 2, end: 3, rule: 0, replacement: '' }]);
    expect(find(`x${BOUNDARY}cat${BOUNDARY}y`, [rule('cat', '', WORD)]).map((match) => match.start)).toEqual([2]);
  });
});

describe('keepAllCaps', () => {
  const caps = { keepAllCaps: true };
  const renamed = rule('Acme Pvt Ltd', 'Nova Technologies');

  it('writes the replacement in capitals where the match is in capitals', () => {
    const text = 'ACME PVT LTD, Acme Pvt Ltd, acme pvt ltd, Acme PVT Ltd';
    expect(replacements(text, [renamed], caps)).toEqual([
      'NOVA TECHNOLOGIES',
      'Nova Technologies',
      'Nova Technologies',
      'Nova Technologies',
    ]);
    expect(replacements('WEG', [rule('weg', 'Straße')], caps)).toEqual(['STRASSE']);
  });

  it('writes the replacement as typed when the find text itself was typed in capitals', () => {
    expect(replacements('ACME acme', [rule('ACME', 'Nova')], caps)).toEqual(['Nova', 'Nova']);
  });

  it('needs a cased letter in the match', () => {
    expect(replacements('12-34', [rule('12-34', 'x-y')], caps)).toEqual(['x-y']);
    expect(replacements('東京', [rule('東京', 'Tokyo')], caps)).toEqual(['Tokyo']);
    expect(replacements('TOKYO 東京', [rule('tokyo 東京', 'Kyoto')], caps)).toEqual(['KYOTO']);
  });

  it('does not take a single capital for shouting', () => {
    expect(replacements('I agree', [rule('i', 'we')], caps)).toEqual(['we']);
    expect(replacements('Plan A', [rule('a', 'one', WORD)], caps)).toEqual(['one']);
    expect(replacements('AB', [rule('ab', 'one')], caps)).toEqual(['ONE']);
  });

  it('applies only to literal rules, and only when asked for', () => {
    expect(replacements('ACME PVT LTD', [renamed])).toEqual(['Nova Technologies']);
    expect(replacements('ACME', [rule('acme', 'Nova', REGEX)], caps)).toEqual(['Nova']);
  });
});

describe('curly quotes', () => {
  const loose = { looseTypography: true };

  it('writes the replacement with curly quotes where the match has them', () => {
    const quoted = rule(`Acme's "best"`, `Nova's "finest" ("really")`);
    expect(replacements('Acme\u2019s \u201Cbest\u201D', [quoted], loose)).toEqual([
      'Nova\u2019s \u201Cfinest\u201D (\u201Creally\u201D)',
    ]);
    expect(replacements(`Acme's "best"`, [quoted], loose)).toEqual([`Nova's "finest" ("really")`]);
  });

  it('takes one curly quote in the match as the sign for all quotes of the replacement', () => {
    expect(replacements('Acme\u2019s', [rule("Acme's", `"Nova" & Co's`)], loose)).toEqual([
      '\u201CNova\u201D & Co\u2019s',
    ]);
    expect(replacements('\u201CAcme\u201D', [rule('"Acme"', "Nova's")], loose)).toEqual(['Nova\u2019s']);
  });

  it('opens a double quote at the start and after white space or an opening bracket', () => {
    const template = `"a" ("b") ["c"]\t"d" x"y" {"e"}`;
    expect(replacements('\u201Cq\u201D', [rule('"q"', template)], loose)).toEqual([
      '\u201Ca\u201D (\u201Cb\u201D) [\u201Cc\u201D]\t\u201Cd\u201D x\u201Dy\u201D {\u201Ce\u201D}',
    ]);
  });

  it('writes the replacement as typed when the quote was typed curly, or found straight', () => {
    expect(replacements('Acme\u2019s', [rule('Acme\u2019s', "Nova's")], loose)).toEqual(["Nova's"]);
    expect(replacements("Acme's", [rule('Acme\u2019s', "Nova's")], loose)).toEqual(["Nova's"]);
    expect(replacements('Acme\u2019s', [rule('Acme.s', "Nova's", REGEX)], loose)).toEqual(["Nova's"]);
  });

  it('combines with keepAllCaps', () => {
    expect(replacements('ACME\u2019S', [rule("Acme's", "Nova's")], { ...loose, keepAllCaps: true })).toEqual([
      'NOVA\u2019S',
    ]);
  });
});
