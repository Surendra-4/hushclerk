import { describe, expect, it } from 'vitest';
import { defaultPattern } from './file-names';

describe('the pattern a list starts with', () => {
  it('names the files by name, or by ID where the list has IDs and no names', () => {
    expect(defaultPattern({ nameColumn: 1, idColumn: 0 })).toBe('{name}_{period}.pdf');
    expect(defaultPattern({ idColumn: 0 })).toBe('{id}_{period}.pdf');
    expect(defaultPattern({})).toBe('{name}_{period}.pdf');
  });
});
