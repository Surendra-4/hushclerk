import { describe, expect, it } from 'vitest';
import { unreadable } from './problem';

describe('unreadable', () => {
  it('names the file and says how to go on', () => {
    expect(unreadable(['records.mdb'])).toEqual({
      message: 'records.mdb could not be read from your computer.',
      advice: 'Check that it has finished downloading or copying and has not been moved, then choose it again.',
    });
  });

  it('names the first of several and counts the others', () => {
    expect(unreadable(['a.docx', 'b.docx']).message).toBe('a.docx and 1 more could not be read from your computer.');
    expect(unreadable(['a.docx', 'b.docx', 'c.docx']).message).toBe(
      'a.docx and 2 more could not be read from your computer.',
    );
  });
});
