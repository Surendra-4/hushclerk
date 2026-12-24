import { describe, expect, it } from 'vitest';
import { apply, issueMessages, RENAME, scan, summary } from './helpers';

const FILE = 'excel/notes.xlsx';
const NOTES = 'xl/comments/comment1.xml';
const THREADS = 'xl/threadedComments/threadedComment1.xml';

describe('notes and threaded comments', () => {
  it('reports notes, the comments of a thread, and the copy of the thread kept for older versions', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(summary(report.matches)).toEqual([
      'comment | Summary!C3 note | Acme Pvt Ltd -> Nova Technologies | x1',
      'comment | Summary!D4 comment (copy for older Excel) | Acme Pvt Ltd -> Nova Technologies | x1',
      'comment | Summary!D4 comment (copy for older Excel) | Acme Pvt Ltd -> Nova Technologies | x1',
      'comment | Summary!E5 note | Acme Pvt Ltd -> Nova Technologies | x1',
      'comment | Summary!B7 note | Acme Pvt Ltd -> Nova Technologies | x1',
      'comment | Summary!D4 comment | Acme Pvt Ltd -> Nova Technologies | x1',
      'comment | Summary!D4 comment | Acme Pvt Ltd -> Nova Technologies | x1',
    ]);
    expect(report.matches.find((match) => match.where.label === 'Summary!E5 note')?.mixedFormatting).toBe(true);
    expect(report.matches.find((match) => match.where.label === 'Summary!B7 note')?.before).toBe('Asha: ');
  });

  it('reports a comment that mentions a person instead of changing it', async () => {
    const report = await scan(FILE, [RENAME]);
    expect(issueMessages(report, 'left-unchanged')).toEqual([
      '"Acme Pvt Ltd" in Summary!F6 comment was left unchanged: it mentions a person, and the mention is tied to its position in the text.',
    ]);
  });

  it('passes over both when notes and comments are switched off', async () => {
    const report = await scan(FILE, [RENAME], { notesAndComments: false });
    expect(report.matches).toEqual([]);
    expect(report.issues).toEqual([]);
  });

  it('rewrites the text of notes and comments', async () => {
    const { result, changed, after } = await apply(FILE, [RENAME]);
    expect(result.applied).toBe(7);
    expect(changed).toEqual([NOTES, THREADS]);
    const notes = after.get(NOTES);
    expect(notes).toContain('<comment ref="C3" authorId="0" shapeId="0"><text><t>Check with Nova Technologies</t></text>');
    expect(notes).toContain('Comment:\n    Has Nova Technologies signed?\n\nReply:\n    Yes, Nova Technologies signed on Monday.</t>');
    expect(notes).toContain('<t xml:space="preserve">Nova Technologies</t></r><r><rPr><sz val="9"/>');
    expect(notes).toContain('<t xml:space="preserve">\nNova Technologies pays in 30 days</t>');
    const threads = after.get(THREADS);
    expect(threads).toContain('<text>Has Nova Technologies signed?</text>');
    expect(threads).toContain('<text>Yes, Nova Technologies signed on Monday.</text>');
    expect(threads).toContain('<text>@Asha Rao please call Acme Pvt Ltd</text><mentions>');
  });
});
