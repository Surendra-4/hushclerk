import { describe, expect, it } from 'vitest';
import {
  doneSentence,
  foundSentence,
  foundSoFarSentence,
  leadIn,
  leadOut,
  linesOf,
  matchNotes,
  replacedSentence,
  willChangeSentence,
} from './words';

describe('the sentences of the screen', () => {
  it('say what a preview found', () => {
    expect(foundSentence(412, 97, 130)).toBe('412 matches in 97 of 130 files');
    expect(foundSentence(1, 1, 3)).toBe('1 match in 1 of 3 files');
    expect(foundSentence(2310, 1100, 1100)).toBe('2,310 matches in all 1,100 files');
    expect(foundSentence(5, 2, 2)).toBe('5 matches in both files');
    expect(foundSentence(3, 1, 1)).toBe('3 matches in 1 file');
    expect(foundSentence(0, 0, 130)).toBe('No matches in 130 files');
  });

  it('say what the ZIP of a finished job holds, and what could not be changed', () => {
    const job = { replacements: 412, files: 97, failed: [] };
    expect(doneSentence(job, { changes: 'changes.csv', notChanged: null })).toBe(
      'It holds 412 replacements in 97 files, and changes.csv, which lists each one.',
    );
    expect(doneSentence({ ...job, failed: ['a.docx'] }, { changes: 'changes.csv', notChanged: 'not-changed.csv' })).toBe(
      'It holds 412 replacements in 97 files, and changes.csv, which lists each one. 1 file could not be changed: a.docx. What was left as it was, and why, is in not-changed.csv.',
    );
  });

  it('say what has been found while files are still being checked', () => {
    expect(foundSoFarSentence(120, 30, 37)).toBe('120 matches in 30 of the 37 files checked so far');
    expect(foundSoFarSentence(0, 0, 1)).toBe('No matches in the 1 file checked so far');
  });

  it('show the end of the text before a match, from a whole word', () => {
    expect(leadIn('Write to ')).toBe('Write to ');
    expect(leadIn('This agreement is made between the supplier named below and ')).toBe('…the supplier named below and ');
    expect(leadIn('Supercalifragilisticexpialidocious-and-then-some ')).toBe('…ticexpialidocious-and-then-some ');
  });

  it('mark the text after a match as cut short only when the engine cut it', () => {
    expect(leadOut(' for a quote.')).toBe(' for a quote.');
    const cut = ' and its subsidiaries, hereinafter called the Supplier, who ';
    expect(cut).toHaveLength(60);
    expect(leadOut(cut)).toBe(' and its subsidiaries, hereinafter called the Supplier, who…');
  });

  it('split found text at the line breaks that one row of a list cannot show', () => {
    expect(linesOf('Acme Pvt Ltd')).toEqual(['Acme Pvt Ltd']);
    expect(linesOf('Acme\nPvt Ltd')).toEqual(['Acme', 'Pvt Ltd']);
    expect(linesOf('Acme\r\nPvt\u2028Ltd')).toEqual(['Acme', 'Pvt', 'Ltd']);
  });

  it('say quietly what else a match does', () => {
    expect(matchNotes({ found: 'Acme Pvt Ltd', mixedFormatting: false, occurrences: 1 })).toEqual([]);
    expect(matchNotes({ found: 'Acme Pvt Ltd', mixedFormatting: true, occurrences: 40 })).toEqual([
      'Changes 40 cells.',
      'Takes the formatting of its first character.',
    ]);
    expect(matchNotes({ found: 'Acme\nPvt Ltd', mixedFormatting: true, occurrences: 0 })).toEqual([
      'The line break is removed.',
      'Takes the formatting of its first character.',
    ]);
    expect(matchNotes({ found: '14 Mill Road\nAndheri East\nMumbai', mixedFormatting: false, occurrences: 1 })).toEqual([
      'The line breaks are removed.',
    ]);
  });

  it('say what a run will do and what it did', () => {
    expect(willChangeSentence(97)).toBe('97 files will change');
    expect(willChangeSentence(1)).toBe('1 file will change');
    expect(replacedSentence(412, 97)).toBe('412 replacements in 97 files');
    expect(replacedSentence(1, 1)).toBe('1 replacement in 1 file');
  });
});
