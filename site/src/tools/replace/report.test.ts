import type { Match } from '@odt/replace';
import { describe, expect, it } from 'vitest';
import type { FileResult, Note } from './preview';
import { bundleOf, changeRows, CHANGES_NAME, NOT_CHANGED_NAME, notChangedRows, outcomeOf, uniqueNames } from './report';

function match(id: number, label: string, found: string, replacement: string): Match {
  return {
    id,
    rule: 0,
    part: 'word/document.xml',
    where: { kind: 'body', label },
    before: '',
    found,
    after: '',
    replacement,
    mixedFormatting: false,
    occurrences: 1,
  };
}

const HEADER = match(0, 'Header', 'Acme Pvt Ltd', 'Nova Technologies');
const BODY = match(1, 'Body', 'ACME PVT LTD', 'NOVA TECHNOLOGIES');
const FOOTNOTE = match(2, 'Footnote 1', 'Acme Pvt Ltd', 'Nova Technologies');

const FORMULA: Note = {
  severity: 'warning',
  code: 'left-unchanged',
  message: '“Acme Pvt Ltd” in Costs!C2 was left unchanged: it is part of a formula.',
};
const SIGNED: Note = { severity: 'warning', code: 'signed', message: 'This file is digitally signed.' };

const result = (matches: Match[], notes: Note[] = []): FileResult => ({ matches, notes });

describe('outcomeOf', () => {
  it('records every match that was written', () => {
    const found = result([HEADER, BODY, FOOTNOTE]);
    expect(outcomeOf({ path: 'letter.docx', result: found, applied: found })).toEqual({
      path: 'letter.docx',
      written: [HEADER, BODY, FOOTNOTE],
      reasons: [],
    });
  });

  it('leaves a match that was switched off out of the changes and says why it is still there', () => {
    const found = result([HEADER, BODY, FOOTNOTE]);
    const outcome = outcomeOf({ path: 'letter.docx', result: found, applied: found, off: new Set([1]) });
    expect(outcome.written).toEqual([HEADER, FOOTNOTE]);
    expect(outcome.reasons).toEqual(['“ACME PVT LTD” in Body was left unchanged: it was switched off in the preview.']);
  });

  it('passes on what the engine left unchanged, but not a caution about a file that did change', () => {
    const found = result([HEADER], [SIGNED, FORMULA]);
    expect(outcomeOf({ path: 'costs.xlsx', result: found, applied: found }).reasons).toEqual([FORMULA.message]);
  });

  it('explains a file with every match switched off by those matches', () => {
    const outcome = outcomeOf({ path: 'letter.docx', result: result([HEADER, BODY]), off: new Set([0, 1]) });
    expect(outcome.written).toEqual([]);
    expect(outcome.reasons).toHaveLength(2);
  });

  it('says that a file had no matches', () => {
    expect(outcomeOf({ path: 'minutes.docx', result: result([], [SIGNED]) }).reasons).toEqual([
      'No matches were found in this file.',
    ]);
  });

  it('gives the reason a file could not be read, was not taken, or was left out of the job', () => {
    const locked: Note = { severity: 'error', code: 'password-protected', message: 'This file is protected with a password.' };
    const refusal: Note = { severity: 'error', message: 'This is not a Word, PowerPoint or Excel file.' };
    expect(outcomeOf({ path: 'locked.docx', result: result([], [locked]) }).reasons).toEqual([locked.message]);
    expect(outcomeOf({ path: 'scan.pdf', refusal }).reasons).toEqual([refusal.message]);
    expect(outcomeOf({ path: 'fourth.docx', result: result([HEADER]), leftOut: 'The free limit is 3 files.' })).toEqual({
      path: 'fourth.docx',
      written: [],
      reasons: ['The free limit is 3 files.'],
    });
  });
});

describe('report rows', () => {
  const outcomes = [
    outcomeOf({ path: 'Letters/offer.docx', result: result([HEADER, BODY]), applied: result([HEADER, BODY]), off: new Set([1]) }),
    outcomeOf({ path: 'minutes.docx', result: result([]) }),
    outcomeOf({ path: 'costs.xlsx', result: result([FOOTNOTE], [FORMULA]), applied: result([FOOTNOTE], [FORMULA]) }),
  ];

  it('lists each change with its file, its place, what was found and what replaced it', () => {
    expect(changeRows(outcomes)).toEqual([
      ['Letters/offer.docx', 'Header', 'Acme Pvt Ltd', 'Nova Technologies'],
      ['costs.xlsx', 'Footnote 1', 'Acme Pvt Ltd', 'Nova Technologies'],
    ]);
  });

  it('lists each thing that was not changed with its file and the reason', () => {
    expect(notChangedRows(outcomes)).toEqual([
      ['Letters/offer.docx', '“ACME PVT LTD” in Body was left unchanged: it was switched off in the preview.'],
      ['minutes.docx', 'No matches were found in this file.'],
      ['costs.xlsx', FORMULA.message],
    ]);
  });
});

describe('uniqueNames', () => {
  it('keeps names that are already different', () => {
    expect(uniqueNames(['a.docx', 'Sub/a.docx', 'b.xlsx'])).toEqual(['a.docx', 'Sub/a.docx', 'b.xlsx']);
  });

  it('numbers a repeated name before its ending, as a file manager numbers a copy', () => {
    expect(uniqueNames(['offer.docx', 'offer.docx', 'Sub/offer.docx', 'offer.docx'])).toEqual([
      'offer.docx',
      'offer (2).docx',
      'Sub/offer.docx',
      'offer (3).docx',
    ]);
  });

  it('treats names that differ only in capitals, or in how an accent is stored, as the same name', () => {
    expect(uniqueNames(['Offer.DOCX', 'offer.docx', 'Re\u0301sume\u0301.docx', 'R\u00e9sum\u00e9.docx'])).toEqual([
      'Offer.DOCX',
      'offer (2).docx',
      'Re\u0301sume\u0301.docx',
      'R\u00e9sum\u00e9 (2).docx',
    ]);
  });

  it('steps over a number that is already taken', () => {
    expect(uniqueNames(['a.docx', 'a (2).docx', 'a.docx'])).toEqual(['a.docx', 'a (2).docx', 'a (3).docx']);
  });

  it('numbers a name without an ending at its end, also when a folder has a dot in its name', () => {
    expect(uniqueNames(['v1.2/notes', 'v1.2/notes', '.hidden', '.hidden'])).toEqual([
      'v1.2/notes',
      'v1.2/notes (2)',
      '.hidden',
      '.hidden (2)',
    ]);
  });

  it('keeps the names of the two reports for the reports', () => {
    expect(uniqueNames(['changes.csv', 'Not-Changed.csv', 'Sub/changes.csv'], [CHANGES_NAME, NOT_CHANGED_NAME])).toEqual([
      'changes (2).csv',
      'Not-Changed (2).csv',
      'Sub/changes.csv',
    ]);
  });
});

describe('bundleOf', () => {
  const blob = (text: string): Blob => new Blob([text]);
  const report = { name: CHANGES_NAME, data: blob('the report') };
  const files = [
    { path: 'Letters/offer.docx', original: blob('old offer'), changed: blob('new offer') },
    { path: 'minutes.docx', original: blob('minutes') },
    { path: 'offer.docx', original: blob('old second offer'), changed: blob('new second offer') },
    { path: 'Offer.docx', original: blob('old third offer'), changed: blob('new third offer') },
    { path: 'changes.csv', original: blob('a list of their own') },
  ];

  const contents = (entries: { name: string; data: Blob | Uint8Array }[]): Promise<[string, string][]> =>
    Promise.all(
      entries.map(async ({ name, data }): Promise<[string, string]> => [
        name,
        data instanceof Blob ? await data.text() : new TextDecoder().decode(data),
      ]),
    );

  it('holds the changed files under their own paths, then the reports', async () => {
    expect(await contents(bundleOf(files, [report], false))).toEqual([
      ['Letters/offer.docx', 'new offer'],
      ['offer.docx', 'new second offer'],
      ['Offer (2).docx', 'new third offer'],
      ['changes.csv', 'the report'],
    ]);
  });

  it('adds the files that were not changed, as they were, when asked to', async () => {
    expect(await contents(bundleOf(files, [report], true))).toEqual([
      ['Letters/offer.docx', 'new offer'],
      ['minutes.docx', 'minutes'],
      ['offer.docx', 'new second offer'],
      ['Offer (2).docx', 'new third offer'],
      ['changes (2).csv', 'a list of their own'],
      ['changes.csv', 'the report'],
    ]);
  });
});
