import { describe, expect, it } from 'vitest';
import { emptyFile, unreadable } from './problem';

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

describe('emptyFile', () => {
  it('names the file and says what may have become of it', () => {
    expect(emptyFile('plan.xer')).toEqual({
      message: 'plan.xer is empty.',
      advice: 'There is nothing in it to read. If it was downloaded or copied, check that the copy finished.',
    });
  });
});
