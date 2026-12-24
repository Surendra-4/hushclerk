/**
 * Found on the real-file corpus: a Word 97 document that someone had given a .docm name was
 * reported as protected with a password, and its owner was told to remove a password it never
 * had. An old binary document and an encrypted modern one share a container; they differ in the
 * streams it holds.
 *
 * The .doc and .xls fixtures are LibreOffice's; scripts/corpus/make-regress-fixtures.sh makes them.
 */
import { describe, expect, it } from 'vitest';
import { apply, scan } from '../../src/index';
import { fixture, rule } from './support';

const RENAME = [rule('Acme Pvt Ltd', 'Nova Technologies')];

/**
 * The start of a compound file whose directory names these streams: the header sector, then for
 * each stream a directory entry of 128 bytes with the name in UTF-16 and, at byte 64, the name's
 * length in bytes with its closing zero. Enough of the container for a file to be told by its
 * streams.
 */
function compoundFileWith(...streams: string[]): Blob {
  const bytes = new Uint8Array(512 + 128 * streams.length);
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  streams.forEach((stream, index) => {
    const entry = 512 + 128 * index;
    for (let at = 0; at < stream.length; at++) bytes[entry + at * 2] = stream.charCodeAt(at);
    bytes[entry + 64] = (stream.length + 1) * 2;
  });
  return new Blob([bytes]);
}

describe('an old binary document under a modern name', () => {
  it.each([
    ['old-word.doc', 'contract.docx', '.doc', 'Word', '.docx'],
    ['old-excel.xls', 'budget.xlsx', '.xls', 'Excel', '.xlsx'],
  ])('%s named %s is reported as the old format', async (file, name, old, app, modern) => {
    const report = await scan(await fixture(file), name, RENAME);

    expect(report.kind).toBeNull();
    expect(report.matches).toEqual([]);
    expect(report.issues).toHaveLength(1);
    const [issue] = report.issues;
    expect(issue).toMatchObject({ code: 'legacy-format', severity: 'error' });
    expect(issue.message).toContain(`in the ${old} format`);
    expect(issue.message).toContain(`open it in ${app}, save it as ${modern}`);
  });

  it.each([
    ['PowerPoint Document', 'pitch.pptx', 'open it in PowerPoint, save it as .pptx'],
    // The workbook stream of Excel 5 and 95.
    ['Book', 'budget.xlsx', 'open it in Excel, save it as .xlsx'],
  ])('is told by its %s stream', async (stream, name, advice) => {
    const report = await scan(compoundFileWith(stream), name, RENAME);

    expect(report.issues.map((issue) => issue.code)).toEqual(['legacy-format']);
    expect(report.issues[0].message).toContain(advice);
  });

  it('is named for what it holds, not for the name it was given', async () => {
    const report = await scan(await fixture('old-word.doc'), 'figures.xlsx', RENAME);

    expect(report.issues[0].message).toContain('open it in Word, save it as .docx');
  });

  it('is refused the same way when applying', async () => {
    const result = await apply(await fixture('old-excel.xls'), 'budget.xlsm', RENAME);

    expect(result.output).toBeNull();
    expect(result.applied).toBe(0);
    expect(result.issues.map((issue) => issue.code)).toEqual(['legacy-format']);
  });
});

describe('a document encrypted with a password', () => {
  it('is still reported as protected with a password', async () => {
    const report = await scan(await fixture('encrypted.docx'), 'contract.docx', RENAME);

    expect(report.kind).toBeNull();
    expect(report.issues).toHaveLength(1);
    expect(report.issues[0]).toMatchObject({ code: 'password-protected', severity: 'error' });
  });

  // Word 2007 leaves a stub of the old format's main stream beside the encrypted package, as in
  // three files of the corpus: that stream alone does not make a file an old document.
  it.each([
    ['WordDocument', 'EncryptedPackage'],
    ['EncryptedPackage', 'EncryptionInfo', 'WordDocument'],
  ])('is so reported when a WordDocument stream lies beside the encrypted package (%s first)', async (...streams) => {
    const report = await scan(compoundFileWith(...streams), 'contract.docx', RENAME);

    expect(report.issues.map((issue) => issue.code)).toEqual(['password-protected']);
  });

  it('is so reported when its streams cannot be told at all', async () => {
    const report = await scan(compoundFileWith('SomethingElse'), 'contract.docx', RENAME);

    expect(report.issues.map((issue) => issue.code)).toEqual(['password-protected']);
  });
});
