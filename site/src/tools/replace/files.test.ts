import { describe, expect, it } from 'vitest';
import { ACCEPT, countByKind, officeKind, replacesSample, withAdded } from './files';

function added(path: string, content = 'x', lastModified = 1): { file: File; path: string } {
  return { file: new File([content], path.slice(path.lastIndexOf('/') + 1), { lastModified }), path };
}

describe('officeKind', () => {
  it('knows the current formats of all three applications, whatever the capitals', () => {
    expect(officeKind('Contracts/Lease.DOCX')).toBe('word');
    expect(officeKind('template.dotm')).toBe('word');
    expect(officeKind('Board deck.pptx')).toBe('powerpoint');
    expect(officeKind('show.ppsx')).toBe('powerpoint');
    expect(officeKind('Budget.xlsm')).toBe('excel');
  });

  it('takes nothing else for an Office file', () => {
    expect(officeKind('old.doc')).toBeNull();
    expect(officeKind('ledger.xlsb')).toBeNull();
    expect(officeKind('scan.pdf')).toBeNull();
    expect(officeKind('archive.docx.zip')).toBeNull();
    expect(officeKind('v2.docx/README')).toBeNull();
    expect(officeKind('.docx')).toBeNull();
  });

  it('offers the file dialog every ending it takes', () => {
    expect(ACCEPT).toHaveLength(14);
    for (const ending of ACCEPT) expect(officeKind(`file${ending}`)).not.toBeNull();
  });
});

describe('withAdded', () => {
  it('lists new files after the ones already there, each with an id of its own', () => {
    const first = withAdded([], [added('a.docx'), added('b.pdf')]);
    const both = withAdded(first, [added('c.xlsx')]);
    expect(both.map(({ id, path, kind }) => [id, path, kind])).toEqual([
      [1, 'a.docx', 'word'],
      [2, 'b.pdf', null],
      [3, 'c.xlsx', 'excel'],
    ]);
  });

  it('lists a file once when it is added twice', () => {
    const once = withAdded([], [added('Reports/q1.docx')]);
    expect(withAdded(once, [added('Reports/q1.docx'), added('Reports/q2.docx')]).map((file) => file.path)).toEqual([
      'Reports/q1.docx',
      'Reports/q2.docx',
    ]);
  });

  it('keeps two different files that share a name', () => {
    const files = withAdded([], [added('offer.docx', 'for the first client'), added('offer.docx', 'for the second')]);
    expect(files).toHaveLength(2);
  });
});

describe('replacesSample', () => {
  const sample = [added('Sample agreement.docx'), added('Sample price list.xlsx')];
  const sampleFiles = new Set(sample.map(({ file }) => file));

  it('is so once the visitor adds a file of their own beside the sample files, even one of the same name', () => {
    const listed = withAdded([], sample);
    expect(replacesSample(listed, [added('Letter.docx')], sampleFiles)).toBe(true);
    expect(replacesSample(listed, [added('Sample agreement.docx')], sampleFiles)).toBe(true);
  });

  it('is not so for the sample files themselves, for nothing added, or in a job without them', () => {
    expect(replacesSample([], sample, sampleFiles)).toBe(false);
    expect(replacesSample(withAdded([], sample), [], sampleFiles)).toBe(false);
    expect(replacesSample(withAdded([], [added('Letter.docx')]), [added('Minutes.docx')], sampleFiles)).toBe(false);
  });
});

describe('countByKind', () => {
  it('counts the files of each application and the ones that are none of them', () => {
    const files = withAdded(
      [],
      [added('a.docx'), added('b.docm'), added('c.xlsx'), added('notes.txt'), added('old.doc'), added('d.dotx')],
    );
    expect(countByKind(files)).toEqual([
      { kind: 'word', count: 3 },
      { kind: 'excel', count: 1 },
      { kind: null, count: 2 },
    ]);
  });
});
