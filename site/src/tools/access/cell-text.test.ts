import { describe, expect, it } from 'vitest';
import { cellText, isNumberColumn } from './cell-text';

/** A date as the engine gives it: the stored wall-clock time in the UTC fields. */
const stored = (year: number, month: number, day: number, hours = 0, minutes = 0, seconds = 0): Date =>
  new Date(Date.UTC(year, month - 1, day, hours, minutes, seconds));

describe('cellText', () => {
  it('shows an empty field as blank, never as a word', () => {
    expect(cellText(null, 'text')).toBe('');
    expect(cellText(null, 'long-integer')).toBe('');
    expect(cellText(null, 'date-time')).toBe('');
  });

  it('shows text as it is, placeholders for binary values included', () => {
    expect(cellText('Zoë Müller-O’Brien', 'text')).toBe('Zoë Müller-O’Brien');
    expect(cellText('[OLE object, 24.5 KB]', 'ole-object')).toBe('[OLE object, 24.5 KB]');
  });

  it('shows the start of a text too long to be read in a cell', () => {
    const shown = cellText('x'.repeat(40_000), 'long-text');

    expect(shown).toBe(`${'x'.repeat(1000)}…`);
    expect(cellText('x'.repeat(1000), 'long-text')).toHaveLength(1000);
  });

  it('does not cut a long text in the middle of a character', () => {
    // An emoji takes two units, and the cut would fall between them.
    const shown = cellText(`${'x'.repeat(999)}😀${'x'.repeat(100)}`, 'long-text');

    expect(shown).toBe(`${'x'.repeat(999)}…`);
  });

  it('shows yes/no in words', () => {
    expect(cellText(true, 'yes-no')).toBe('Yes');
    expect(cellText(false, 'yes-no')).toBe('No');
  });

  it('leaves whole numbers ungrouped, since most are ids and years', () => {
    expect(cellText(10248, 'auto-number')).toBe('10248');
    expect(cellText(2024, 'integer')).toBe('2024');
    expect(cellText(-12345, 'long-integer')).toBe('-12345');
    expect(cellText(1234.5678, 'double')).toBe('1234.5678');
  });

  it('shows money with its thousands grouped and two decimals, keeping a third and fourth that are stored', () => {
    expect(cellText(12500.5, 'currency')).toBe('12,500.50');
    expect(cellText(0, 'currency')).toBe('0.00');
    expect(cellText(-45.25, 'currency')).toBe('-45.25');
    expect(cellText(9999.9999, 'currency')).toBe('9,999.9999');
  });

  it('shows digits too long for a number exactly as the engine hands them over', () => {
    expect(cellText('922337203685477.5807', 'currency')).toBe('922337203685477.5807');
    expect(cellText('9007199254740993', 'big-integer')).toBe('9007199254740993');
  });

  it('shows a date so that it reads the same in every country', () => {
    expect(cellText(stored(1996, 7, 4), 'date-time')).toBe('04 Jul 1996');
    expect(cellText(stored(2011, 12, 25), 'date-time')).toBe('25 Dec 2011');
  });

  it('adds the time of day only when the value has one', () => {
    expect(cellText(stored(2024, 3, 15, 13, 45, 30), 'date-time')).toBe('15 Mar 2024 13:45:30');
    expect(cellText(stored(2020, 2, 29, 10, 15), 'date-time')).toBe('29 Feb 2020 10:15:00');
    expect(cellText(stored(9999, 12, 31, 23, 59, 59), 'date-time')).toBe('31 Dec 9999 23:59:59');
  });

  it('shows dates from before 1970, where the count of milliseconds is negative', () => {
    expect(cellText(stored(1850, 5, 1), 'date-time')).toBe('01 May 1850');
    expect(cellText(stored(1850, 5, 1, 6), 'date-time')).toBe('01 May 1850 06:00:00');
  });

  it('shows a time without a date as the engine gives it', () => {
    expect(cellText('08:30:00', 'date-time')).toBe('08:30:00');
  });
});

describe('isNumberColumn', () => {
  it('is true for the columns whose digits should line up', () => {
    for (const type of ['byte', 'integer', 'long-integer', 'big-integer', 'single', 'double', 'decimal', 'currency', 'auto-number'] as const) {
      expect(isNumberColumn(type), type).toBe(true);
    }
  });

  it('is false for text, dates, yes/no and everything stored as bytes', () => {
    for (const type of ['text', 'long-text', 'hyperlink', 'yes-no', 'date-time', 'date-time-extended', 'guid', 'ole-object', 'binary', 'attachment', 'multi-value'] as const) {
      expect(isNumberColumn(type), type).toBe(false);
    }
  });
});
