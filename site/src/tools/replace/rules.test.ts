import { describe, expect, it } from 'vitest';
import {
  edited,
  isListPaste,
  MAX_RULES,
  newRule,
  pasteIntoFind,
  problemOf,
  rulesFromPaste,
  usableRules,
  withoutSample,
  withSample,
  withSpareRule,
} from './rules';
import type { RuleDraft } from './rules';

const WHOLE_FIELD = (rule: RuleDraft) => ({ start: 0, end: rule.find.length });

/** What a visitor reads off the list: each rule's two fields. */
const fields = (rules: readonly RuleDraft[]) => rules.map(({ find, replace }) => [find, replace]);

describe('rulesFromPaste', () => {
  it('reads two columns copied from a spreadsheet as find and replacement', () => {
    const copied = 'Acme Pvt Ltd\tNova Technologies\r\n14 Mill Road\t2 Harbour Street\r\n+91 22 5550 0101\t+91 22 5550 0199\r\n';
    expect(rulesFromPaste(copied)).toEqual([
      { find: 'Acme Pvt Ltd', replace: 'Nova Technologies' },
      { find: '14 Mill Road', replace: '2 Harbour Street' },
      { find: '+91 22 5550 0101', replace: '+91 22 5550 0199' },
    ]);
  });

  it('reads one column as phrases with nothing to put in their place yet', () => {
    expect(rulesFromPaste('FY 2025-26\nFY 2024-25')).toEqual([
      { find: 'FY 2025-26', replace: '' },
      { find: 'FY 2024-25', replace: '' },
    ]);
  });

  it('leaves out lines with nothing to find, and ignores columns after the second', () => {
    expect(rulesFromPaste('\n\tNova\n   \nAcme\tNova\tnote for a colleague\n')).toEqual([{ find: 'Acme', replace: 'Nova' }]);
  });

  it('drops the spaces around a cell, which would otherwise be found and replaced with it', () => {
    expect(rulesFromPaste(' Acme Pvt Ltd \t Nova Technologies\u00a0')).toEqual([
      { find: 'Acme Pvt Ltd', replace: 'Nova Technologies' },
    ]);
  });

  it('accepts the line ends of Windows, of Unix and of old Mac files', () => {
    expect(rulesFromPaste('a\t1\r\nb\t2\nc\t3\rd\t4').map((rule) => rule.find)).toEqual(['a', 'b', 'c', 'd']);
  });
});

describe('isListPaste', () => {
  it('tells a list from a phrase the field can take as it is', () => {
    expect(isListPaste('Acme Pvt Ltd')).toBe(false);
    expect(isListPaste('Acme Pvt Ltd\tNova Technologies')).toBe(true);
    expect(isListPaste('Acme Pvt Ltd\n')).toBe(true);
  });
});

describe('pasteIntoFind', () => {
  it('fills an empty rule with the first line and adds a rule below for each further line', () => {
    const spare = newRule();
    const { rules, leftOut } = pasteIntoFind([spare], 0, WHOLE_FIELD(spare), 'Acme\tNova\nMill Road\tHarbour Street\n');
    expect(fields(rules)).toEqual([
      ['Acme', 'Nova'],
      ['Mill Road', 'Harbour Street'],
    ]);
    expect(rules[0].id).toBe(spare.id);
    expect(new Set(rules.map((rule) => rule.id)).size).toBe(2);
    expect(leftOut).toBe(0);
  });

  it('keeps the switches of the rule it fills', () => {
    const strict = newRule({ matchCase: true, wholeWord: true });
    const { rules } = pasteIntoFind([strict], 0, WHOLE_FIELD(strict), 'Sun\tStar\nMoon\tPlanet');
    expect(rules[0]).toMatchObject({ find: 'Sun', replace: 'Star', matchCase: true, wholeWord: true });
    expect(rules[1]).toMatchObject({ find: 'Moon', replace: 'Planet', matchCase: false, wholeWord: false, regex: false });
  });

  it('adds a list below a rule whose text it does not replace, between that rule and the next', () => {
    const first = newRule({ find: 'Acme', replace: 'Nova' });
    const last = newRule({ find: 'Fax', replace: 'Email' });
    const { rules } = pasteIntoFind([first, last], 0, { start: 4, end: 4 }, 'Mill Road\tHarbour Street\nPune\tMumbai');
    expect(fields(rules)).toEqual([
      ['Acme', 'Nova'],
      ['Mill Road', 'Harbour Street'],
      ['Pune', 'Mumbai'],
      ['Fax', 'Email'],
    ]);
  });

  it('puts a single phrase copied with its line break where the selection was', () => {
    const rule = newRule({ find: 'Acme Ltd', replace: 'Nova' });
    const { rules } = pasteIntoFind([rule], 0, { start: 5, end: 8 }, 'Pvt Ltd\r\n');
    expect(fields(rules)).toEqual([['Acme Pvt Ltd', 'Nova']]);
  });

  it('changes nothing when the pasted text holds no phrase', () => {
    const rule = newRule({ find: 'Acme' });
    const drafts = [rule];
    expect(pasteIntoFind(drafts, 0, WHOLE_FIELD(rule), '\n\t\n')).toEqual({ rules: drafts, leftOut: 0 });
  });

  it('stops at the most rules a list holds and says how many lines were left out', () => {
    const spare = newRule();
    const lines = Array.from({ length: MAX_RULES + 5 }, (_, n) => `old ${n}\tnew ${n}`).join('\n');
    const { rules, leftOut } = pasteIntoFind([spare], 0, WHOLE_FIELD(spare), lines);
    expect(rules).toHaveLength(MAX_RULES);
    expect(rules.at(-1)).toMatchObject({ find: `old ${MAX_RULES - 1}` });
    expect(leftOut).toBe(5);
  });
});

describe('withSpareRule', () => {
  it('keeps one blank rule at the end, ready to type into', () => {
    const typed = newRule({ find: 'Acme' });
    const rules = withSpareRule([typed]);
    expect(fields(rules)).toEqual([
      ['Acme', ''],
      ['', ''],
    ]);
    expect(withSpareRule(rules)).toBe(rules);
  });

  it('starts an empty list with a blank rule', () => {
    expect(fields(withSpareRule([]))).toEqual([['', '']]);
  });
});

describe('usableRules', () => {
  it('passes on the rules with something to find, and remembers which draft each was', () => {
    const acme = newRule({ find: 'Acme', replace: 'Nova', wholeWord: true });
    const blank = newRule();
    const replacementOnly = newRule({ replace: 'Nova' });
    const year = newRule({ find: 'FY (\\d{4})', replace: 'Year $1', regex: true });
    expect(usableRules([acme, blank, replacementOnly, year])).toEqual({
      rules: [
        { find: 'Acme', replace: 'Nova', matchCase: false, wholeWord: true, regex: false },
        { find: 'FY (\\d{4})', replace: 'Year $1', matchCase: false, wholeWord: false, regex: true },
      ],
      ids: [acme.id, year.id],
    });
  });

  it('holds back a pattern that is not valid, and takes the same text as a plain phrase', () => {
    const broken = newRule({ find: 'Acme (Pvt', replace: 'Nova', regex: true });
    expect(usableRules([broken]).rules).toEqual([]);
    expect(usableRules([{ ...broken, regex: false }]).ids).toEqual([broken.id]);
  });
});

describe('withSample', () => {
  const changes = [
    { find: 'Acme Pvt Ltd', replace: 'Nova Technologies' },
    { find: 'FY 2025-26', replace: 'FY 2026-27' },
  ];

  it('fills a list with nothing in it, and leaves a blank rule to type into', () => {
    expect(fields(withSample(withSpareRule([]), changes))).toEqual([
      ['Acme Pvt Ltd', 'Nova Technologies'],
      ['FY 2025-26', 'FY 2026-27'],
      ['', ''],
    ]);
  });

  it('leaves a list alone that has anything in it, if only half a rule', () => {
    for (const typed of [newRule({ find: 'Acme' }), newRule({ replace: 'Nova' })]) {
      const rules = withSpareRule([typed]);
      expect(withSample(rules, changes)).toBe(rules);
    }
  });

  it('marks its rules, so that they can be told from the visitor’s own', () => {
    const own = newRule({ find: 'Acme Pvt Ltd', replace: 'Nova Technologies' });
    const rules = [...withSample([], changes).slice(0, 2), own];
    expect(withoutSample(rules)).toEqual([own]);
  });

  it('gives a rule to the visitor once they change its words, and not for a switch', () => {
    const [name] = withSample([], changes);
    for (const change of [{ matchCase: true }, { wholeWord: true }, { find: name.find }]) {
      expect(withoutSample([edited(name, change)])).toEqual([]);
    }
    for (const change of [{ find: 'Acme' }, { replace: '' }]) {
      expect(fields(withoutSample([edited(name, change)]))).toEqual([[change.find ?? name.find, change.replace ?? name.replace]]);
    }
  });

  it('gives a rule to the visitor once they paste something into it', () => {
    const rules = withSample([], changes);
    const phrase = pasteIntoFind(rules, 0, WHOLE_FIELD(rules[0]), 'Acme').rules;
    expect(fields(withoutSample(phrase))).toEqual([
      ['Acme', 'Nova Technologies'],
      ['', ''],
    ]);
    const list = pasteIntoFind(rules, 1, WHOLE_FIELD(rules[1]), 'old\tnew\nleft\tright').rules;
    expect(fields(withoutSample(list))).toEqual([
      ['old', 'new'],
      ['left', 'right'],
      ['', ''],
    ]);
  });
});

describe('problemOf', () => {
  const rule = { replace: '', matchCase: false, wholeWord: false, regex: true };

  it('says what is wrong with a pattern and both ways out of it', () => {
    expect(problemOf({ ...rule, find: 'Acme (Pvt' })).toBe(
      '“Acme (Pvt” is not a valid regular expression. Correct it, or switch off “Pattern” to find these words as they are.',
    );
  });

  it('has nothing to say of a pattern that works, of plain words, or of an empty field', () => {
    expect(problemOf({ ...rule, find: 'Acme (Pvt|Private)' })).toBeUndefined();
    expect(problemOf({ ...rule, find: 'Acme (Pvt', regex: false })).toBeUndefined();
    expect(problemOf({ ...rule, find: '' })).toBeUndefined();
  });
});
