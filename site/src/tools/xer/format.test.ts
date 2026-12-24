import { describe, expect, it } from 'vitest';
import { WRITTEN_DATE, daysInWords, formatDate, formatDateCell, formatDays, formatPercent, formatSpan } from './format';

const at = (year: number, month: number, day: number, hour = 0): number => Date.UTC(year, month - 1, day, hour);

describe('formatDate', () => {
  it('writes dd-Mmm-yy', () => {
    expect(formatDate(at(2026, 3, 2, 8))).toBe('02-Mar-26');
    expect(formatDate(at(2031, 12, 25, 17))).toBe('25-Dec-31');
    expect(formatDate(at(2009, 1, 1))).toBe('01-Jan-09');
  });

  it('takes the day from the wall-clock time in the file, not from a time zone', () => {
    expect(formatDate(at(2026, 3, 2, 0))).toBe('02-Mar-26');
    expect(formatDate(at(2026, 3, 2, 23))).toBe('02-Mar-26');
  });
});

describe('formatDateCell', () => {
  it('marks an actual date with A and a constrained date with an asterisk', () => {
    expect(formatDateCell(at(2026, 3, 2), 'actual')).toBe('02-Mar-26 A');
    expect(formatDateCell(at(2026, 3, 2), 'constrained')).toBe('02-Mar-26*');
    expect(formatDateCell(at(2026, 3, 2), null)).toBe('02-Mar-26');
  });

  it('leaves a missing date empty', () => {
    expect(formatDateCell(null, 'actual')).toBe('');
  });
});

describe('WRITTEN_DATE', () => {
  it('splits a text at its dates, each with its mark', () => {
    const start = formatDateCell(at(2026, 3, 2), 'actual');
    const finish = formatDateCell(at(2026, 5, 28), 'constrained');
    expect(`Start ${start}, finish ${finish}`.split(WRITTEN_DATE)).toEqual(['Start ', '02-Mar-26 A', ', finish ', '28-May-26*', '']);
    expect(`${formatSpan(at(2026, 1, 5), at(2027, 12, 18))}.`.split(WRITTEN_DATE)).toEqual(['', '05-Jan-26', ' to ', '18-Dec-27', '.']);
  });

  it('leaves the word after a date out of it, and a text without dates whole', () => {
    expect('Moved to 07-Apr-26 After all'.split(WRITTEN_DATE)).toEqual(['Moved to ', '07-Apr-26', ' After all']);
    expect('project A-12-Mar, no data date'.split(WRITTEN_DATE)).toEqual(['project A-12-Mar, no data date']);
  });
});

describe('formatSpan', () => {
  it('joins two dates', () => {
    expect(formatSpan(at(2026, 1, 5), at(2027, 12, 18))).toBe('05-Jan-26 to 18-Dec-27');
  });

  it('is empty unless both dates are there', () => {
    expect(formatSpan(null, at(2027, 12, 18))).toBe('');
    expect(formatSpan(at(2026, 1, 5), null)).toBe('');
  });
});

describe('formatDays', () => {
  it('writes whole days without decimals', () => {
    expect(formatDays(10)).toBe('10d');
    expect(formatDays(0)).toBe('0d');
    expect(formatDays(-3)).toBe('-3d');
  });

  it('keeps part days to two places', () => {
    expect(formatDays(2.5)).toBe('2.5d');
    expect(formatDays(10 / 3)).toBe('3.33d');
    expect(formatDays(-0.125)).toBe('-0.13d');
  });

  it('writes a float that rounds to nothing as zero', () => {
    expect(formatDays(-0.001)).toBe('0d');
    expect(formatDays(9.999)).toBe('10d');
  });
});

describe('formatPercent', () => {
  it('writes a percentage of 0 to 100', () => {
    expect(formatPercent(0)).toBe('0%');
    expect(formatPercent(45)).toBe('45%');
    expect(formatPercent(37.5)).toBe('37.5%');
    expect(formatPercent(100 / 3)).toBe('33.33%');
  });
});

describe('daysInWords', () => {
  it('counts days in words, whichever way they point', () => {
    expect(daysInWords(1)).toBe('1 day');
    expect(daysInWords(12)).toBe('12 days');
    expect(daysInWords(-12)).toBe('12 days');
    expect(daysInWords(2.5)).toBe('2.5 days');
    expect(daysInWords(0)).toBe('0 days');
  });
});
