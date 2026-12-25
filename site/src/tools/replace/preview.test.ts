import type { Match } from '@odt/replace';
import { describe, expect, it } from 'vitest';
import { withAdded } from './files';
import type { JobFile } from './files';
import { atFreeLimit, filesToChange, keptCount, previewRows, thingsToCheck, totalsOf, withSwitched } from './preview';
import type { FileResult, Note, PreviewFilter, Results } from './preview';

function match(id: number, rule: number, found = 'Acme Pvt Ltd'): Match {
  return {
    id,
    rule,
    part: 'word/document.xml',
    where: { kind: 'body', label: 'Body' },
    before: 'Write to ',
    found,
    after: ' for a quote.',
    replacement: 'Nova Technologies',
    mixedFormatting: false,
    occurrences: 1,
  };
}

const found = (...matches: Match[]): FileResult => ({ matches, notes: [] });

const PROTECTED: Note = { severity: 'error', code: 'password-protected', message: 'This file is protected with a password.' };
const FORMULA: Note = { severity: 'warning', code: 'left-unchanged', message: '“Acme” in Costs!C2 was left unchanged: it is a formula.' };
const NOT_OFFICE: Note = { severity: 'error', message: 'This is not a Word, PowerPoint or Excel file.' };

const [letter, deck, budget, locked, scan]: JobFile[] = withAdded(
  [],
  ['letter.docx', 'deck.pptx', 'budget.xlsx', 'locked.docx', 'scan.pdf'].map((path) => ({ file: new File([], path), path })),
);

/** letter: rules 0, 0, 1. deck: nothing. budget: rule 1, and a formula left alone. locked: could not be opened. */
const results: Results = new Map([
  [letter.id, found(match(0, 0), match(1, 0), match(2, 1, 'Mill Road'))],
  [deck.id, found()],
  [budget.id, { matches: [match(0, 1, 'Mill Road')], notes: [FORMULA] }],
  [locked.id, { matches: [], notes: [PROTECTED] }],
]);

const files = [letter, deck, budget, locked, scan];

const EVERYTHING: PreviewFilter = { rules: new Set(), onlyWithMatches: false, collapsed: new Set() };

describe('totalsOf', () => {
  it('counts the matches, the files that have any, and the matches of each rule', () => {
    expect(totalsOf(results, 3)).toEqual({ matches: 4, filesWithMatches: 2, perRule: [2, 2, 0] });
  });

  it('counts nothing before a file has been checked', () => {
    expect(totalsOf(new Map(), 2)).toEqual({ matches: 0, filesWithMatches: 0, perRule: [0, 0] });
  });
});

describe('switching matches off', () => {
  it('leaves a file out of the job once all its matches are off, and takes it back when one is on again', () => {
    const budgetOff = withSwitched(new Map(), budget.id, [0], false);
    expect(filesToChange(files, results, budgetOff)).toEqual([letter]);
    expect(filesToChange(files, results, withSwitched(budgetOff, budget.id, [0], true))).toEqual([letter, budget]);
  });

  it('keeps a file in the job while one of its matches is still on', () => {
    const twoOff = withSwitched(new Map(), letter.id, [0, 2], false);
    expect(keptCount(found(match(0, 0), match(1, 0), match(2, 1)), twoOff.get(letter.id))).toBe(1);
    expect(filesToChange(files, results, twoOff)).toEqual([letter, budget]);
  });

  it('forgets a file whose matches are all back on', () => {
    const off = withSwitched(new Map(), letter.id, [1], false);
    expect(withSwitched(off, letter.id, [1], true).size).toBe(0);
  });

  it('does not change the selection it starts from', () => {
    const before = withSwitched(new Map(), letter.id, [1], false);
    withSwitched(before, letter.id, [0, 2], false);
    expect([...(before.get(letter.id) ?? [])]).toEqual([1]);
  });
});

describe('atFreeLimit', () => {
  const changing = ['a.docx', 'b.docx', 'c.pptx', 'd.xlsx', 'e.docx'];

  it('lets the first files through without a licence, in listed order, and holds the rest', () => {
    expect(atFreeLimit(changing, 3, false)).toEqual({ now: ['a.docx', 'b.docx', 'c.pptx'], held: ['d.xlsx', 'e.docx'] });
  });

  it('holds nothing when the job is within the limit', () => {
    expect(atFreeLimit(changing.slice(0, 3), 3, false)).toEqual({ now: ['a.docx', 'b.docx', 'c.pptx'], held: [] });
  });

  it('lets every file through with a licence', () => {
    expect(atFreeLimit(changing, 3, true)).toEqual({ now: changing, held: [] });
  });
});

describe('previewRows', () => {
  const outline = (filter: PreviewFilter): string[] =>
    previewRows(files, results, filter).map((row) =>
      row.type === 'file' ? `${row.file.path}: ${row.state}, ${row.shown.length} shown` : `  match ${row.match.id}`,
    );

  it('lists every file with its matches beneath it', () => {
    expect(outline(EVERYTHING)).toEqual([
      'letter.docx: matches, 3 shown',
      '  match 0',
      '  match 1',
      '  match 2',
      'deck.pptx: none, 0 shown',
      'budget.xlsx: matches, 1 shown',
      '  match 0',
      'locked.docx: skipped, 0 shown',
      'scan.pdf: skipped, 0 shown',
    ]);
  });

  it('folds a collapsed file down to its own row', () => {
    expect(outline({ ...EVERYTHING, collapsed: new Set([letter.id]) }).slice(0, 2)).toEqual([
      'letter.docx: matches, 3 shown',
      'deck.pptx: none, 0 shown',
    ]);
  });

  it('shows only the files with matches when asked to', () => {
    expect(outline({ ...EVERYTHING, onlyWithMatches: true })).toEqual([
      'letter.docx: matches, 3 shown',
      '  match 0',
      '  match 1',
      '  match 2',
      'budget.xlsx: matches, 1 shown',
      '  match 0',
    ]);
  });

  it('narrows to the matches of the chosen rules and drops the files that have none of them', () => {
    expect(outline({ ...EVERYTHING, rules: new Set([0]) })).toEqual([
      'letter.docx: matches, 2 shown',
      '  match 0',
      '  match 1',
    ]);
  });

  it('marks a file that has not been checked yet', () => {
    const partial = new Map([[letter.id, found()]]);
    expect(previewRows([letter, deck], partial, EVERYTHING).map((row) => row.type === 'file' && row.state)).toEqual([
      'none',
      'waiting',
    ]);
  });
});

describe('thingsToCheck', () => {
  it('lists why files were skipped or unreadable and what was left unchanged, in the order of the files', () => {
    const refusals = new Map([[scan.id, NOT_OFFICE]]);
    expect(thingsToCheck(files, refusals, results).map(({ path, note }) => [path, note.message])).toEqual([
      ['budget.xlsx', FORMULA.message],
      ['locked.docx', PROTECTED.message],
      ['scan.pdf', NOT_OFFICE.message],
    ]);
  });
});
