import { expect, it } from 'vitest';
import { hasAcceptedType, markAccepted } from './intake';

const office = ['.docx', '.pptx', '.xlsx'];

it('accepts a file by its extension, whatever its capitals', () => {
  expect(hasAcceptedType('Offer letter.docx', office)).toBe(true);
  expect(hasAcceptedType('BUDGET.XLSX', office)).toBe(true);
  expect(hasAcceptedType('deck.pptx', ['.PPTX'])).toBe(true);
});

it('does not take a longer or a shorter extension for the same one', () => {
  expect(hasAcceptedType('memo.doc', office)).toBe(false);
  expect(hasAcceptedType('memo.docx', ['.doc'])).toBe(false);
  expect(hasAcceptedType('docx', office)).toBe(false);
});

it('marks every file and drops none', () => {
  const files = ['Reports/a.docx', 'Reports/scan.pdf', 'b.XLSX'].map((path) => ({
    file: new File(['x'], path.slice(path.lastIndexOf('/') + 1)),
    path,
  }));

  const marked = markAccepted(files, office);

  expect(marked.map(({ path, accepted }) => [path, accepted])).toEqual([
    ['Reports/a.docx', true],
    ['Reports/scan.pdf', false],
    ['b.XLSX', true],
  ]);
  expect(marked.map(({ file }) => file)).toEqual(files.map(({ file }) => file));
});
