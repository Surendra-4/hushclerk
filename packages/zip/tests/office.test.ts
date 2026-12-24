import { describe, expect, it } from 'vitest';
import { openZip } from '../src/index';
import { docxParagraphs, fixture, hasPythonDocx, saveScratch, sha256, utf8 } from './support';

const PART = 'word/document.xml';

/** The sample document with one company name replaced by another, the way the replace tool edits a part. */
async function renameCompany(): Promise<{ source: Blob; result: Blob; edited: Uint8Array }> {
  const source = await fixture('sample.docx');
  const archive = await openZip(source);
  const xml = new TextDecoder().decode(await archive.read(PART));
  const edited = utf8(xml.replaceAll('ACME Corp', 'Initech LLC'));
  return { source, result: await archive.rewrite(new Map([[PART, edited]])), edited };
}

describe('a Word document written by python-docx', () => {
  it('keeps every other part exactly as it was when one part is rewritten', async () => {
    const { source, result, edited } = await renameCompany();
    const before = await openZip(source);
    const after = await openZip(result);
    expect(after.entries.map((entry) => entry.name)).toEqual(before.entries.map((entry) => entry.name));
    for (const [index, entry] of after.entries.entries()) {
      if (entry.name === PART) {
        expect(entry).toMatchObject({ method: 8, size: edited.length, modified: before.entries[index].modified });
        expect(sha256(await after.read(entry))).toBe(sha256(edited));
      } else {
        expect(entry, entry.name).toEqual(before.entries[index]);
        expect(sha256(await after.read(entry)), entry.name).toBe(sha256(await before.read(entry.name)));
      }
    }
  });

  it.skipIf(!hasPythonDocx)('still opens in python-docx, which reads the new text', async () => {
    const { result } = await renameCompany();
    const paragraphs = docxParagraphs(await saveScratch('rewritten.docx', result));
    expect(paragraphs).toEqual([
      'Quarterly report',
      'The total for Initech LLC is due on Friday.',
      'Initech LLC has agreed to the terms.',
    ]);
  });
});
