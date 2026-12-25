import { expect, it } from 'vitest';
import { counted, formatCount, listed } from './format-count';

it('groups thousands with commas', () => {
  expect(formatCount(1204)).toBe('1,204');
  expect(formatCount(1_000_000)).toBe('1,000,000');
});

it('leaves small numbers as they are', () => {
  expect(formatCount(0)).toBe('0');
  expect(formatCount(999)).toBe('999');
});

it('rounds to a whole number', () => {
  expect(formatCount(1204.6)).toBe('1,205');
});

it('gives a count its noun, in the singular for one', () => {
  expect(counted(1, 'file')).toBe('1 file');
  expect(counted(0, 'file')).toBe('0 files');
  expect(counted(1204, 'row')).toBe('1,204 rows');
});

it('takes the plural as given where adding an s is not enough', () => {
  expect(counted(1204, 'match', 'matches')).toBe('1,204 matches');
  expect(counted(1, 'table has', 'tables have')).toBe('1 table has');
  expect(counted(2, 'table has', 'tables have')).toBe('2 tables have');
});

it('lists up to three names and counts the rest', () => {
  expect(listed([])).toBe('');
  expect(listed(['A'])).toBe('A');
  expect(listed(['A', 'B'])).toBe('A and B');
  expect(listed(['A', 'B', 'C'])).toBe('A, B and C');
  expect(listed(['A', 'B', 'C', 'D', 'E'])).toBe('A, B, C and 2 more');
});
