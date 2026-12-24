import { describe, expect, it } from 'vitest';
import { legacyFormatIssue, openPackage, type OfficePackage } from '../../src/core/package';
import { OFFICE_DOCUMENT_TYPE, skeleton, WORD_MAIN_TYPE, zipOf } from './helpers';

/** The first sector of an OLE compound file: the magic number, then nothing worth reading. */
const COMPOUND_FILE = new Uint8Array(512);
COMPOUND_FILE.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);

const RELATIONSHIPS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

function blob(content: string | Uint8Array<ArrayBuffer>): Blob {
  return new Blob([content]);
}

/** What openPackage makes of a file it refuses: its single issue. */
async function refusal(file: Blob, name: string): Promise<{ code: string; severity: string; message: string }> {
  const opened = await openPackage(file, name);
  expect(opened.pkg).toBeNull();
  expect(opened.kind).toBeNull();
  expect(opened.issues).toHaveLength(1);
  return opened.issues[0];
}

async function open(parts: Record<string, string | Uint8Array>, name = 'letter.docx'): Promise<OfficePackage> {
  const opened = await openPackage(await zipOf(parts), name);
  if (opened.pkg === null) throw new Error(`not opened: ${opened.issues[0]?.code}`);
  return opened.pkg;
}

describe('a file that cannot be processed', () => {
  it.each([
    ['report.doc', '.docx', 'Word'],
    ['Budget.XLS', '.xlsx', 'Excel'],
    ['deck.ppt', '.pptx', 'PowerPoint'],
    ['form.dot', '.dotx', 'Word'],
    ['show.pps', '.ppsx', 'PowerPoint'],
  ])('is a legacy format when %s is an OLE compound file', async (name, successor, app) => {
    const issue = await refusal(blob(COMPOUND_FILE), name);
    expect(issue).toMatchObject({ code: 'legacy-format', severity: 'error' });
    expect(issue.message).toContain(successor);
    expect(issue.message).toContain(app);
  });

  it.each(['report.doc', 'Budget.XLS', 'deck.ppt'])('is told from its name alone when it is %s', async (name) => {
    expect(legacyFormatIssue(name)).toEqual(await refusal(blob(COMPOUND_FILE), name));
  });

  it.each(['report.docx', 'notes.txt', 'report.doc.pdf', 'doc', 'Pot'])('is not told from its name alone when it is %s', (name) => {
    expect(legacyFormatIssue(name)).toBeUndefined();
  });

  it.each(['report.docx', 'book.xlsm', 'deck.PPTX', 'form.dotx'])(
    'is password-protected when %s is an OLE compound file',
    async (name) => {
      const issue = await refusal(blob(COMPOUND_FILE), name);
      expect(issue).toMatchObject({ code: 'password-protected', severity: 'error' });
      expect(issue.message).toContain('password');
    },
  );

  it('is not an Office file when an OLE compound file has any other name', async () => {
    expect(await refusal(blob(COMPOUND_FILE), 'setup.msi')).toMatchObject({ code: 'not-office-file' });
    expect(await refusal(blob(COMPOUND_FILE), 'README')).toMatchObject({ code: 'not-office-file' });
  });

  it('is judged by its name when it is no zip at all', async () => {
    const text = blob('Dear Acme, this is plain text.');
    expect(await refusal(text, 'notes.txt')).toMatchObject({ code: 'not-office-file', severity: 'error' });
    expect(await refusal(text, 'letter.docx')).toMatchObject({ code: 'damaged', severity: 'error' });
    expect(await refusal(blob('{\\rtf1 Dear Acme}'), 'letter.doc')).toMatchObject({ code: 'legacy-format' });
    expect(await refusal(blob(''), 'empty.xlsx')).toMatchObject({ code: 'damaged' });
    expect(await refusal(blob(''), 'empty')).toMatchObject({ code: 'not-office-file' });
  });

  it('is not an Office file when the zip has no [Content_Types].xml', async () => {
    const zip = await zipOf({ mimetype: 'application/vnd.oasis.opendocument.text', 'content.xml': '<doc/>' });
    expect(await refusal(zip, 'letter.odt')).toMatchObject({ code: 'not-office-file', severity: 'error' });
    expect(await refusal(zip, 'letter.docx')).toMatchObject({ code: 'not-office-file' });
  });

  it('is damaged when the zip is cut short or its directory is broken', async () => {
    const whole = new Uint8Array(await (await zipOf({ ...skeleton(), 'word/document.xml': '<doc/>' })).arrayBuffer());
    expect(await refusal(blob(whole.slice(0, whole.length - 40)), 'letter.docx')).toMatchObject({
      code: 'damaged',
      severity: 'error',
    });
    const gap = new Uint8Array(whole.length - 9);
    gap.set(whole.subarray(0, 30));
    gap.set(whole.subarray(39), 30);
    expect(await refusal(blob(gap), 'letter.docx')).toMatchObject({ code: 'damaged' });
  });

  it('is damaged when the content types or the package relationships are not well-formed', async () => {
    const parts = { ...skeleton(), 'word/document.xml': '<doc/>' };
    const badTypes = await zipOf({ ...parts, '[Content_Types].xml': '<Types><Default' });
    expect(await refusal(badTypes, 'letter.docx')).toMatchObject({ code: 'damaged' });
    const badRels = await zipOf({ ...parts, '_rels/.rels': '<Relationships><Relationship Id=' });
    expect(await refusal(badRels, 'letter.docx')).toMatchObject({ code: 'damaged' });
  });

  it('is not an Office file when the package holds another kind of document', async () => {
    const visio = await zipOf(skeleton('visio/document.xml', 'application/vnd.ms-visio.drawing.main+xml'));
    expect(await refusal(visio, 'plan.vsdx')).toMatchObject({ code: 'not-office-file' });
  });

  it('is a format to convert when it is a binary workbook', async () => {
    const binary = await zipOf(skeleton('xl/workbook.bin', 'application/vnd.ms-excel.sheet.binary.macroEnabled.main'));
    const issue = await refusal(binary, 'book.xlsb');
    expect(issue).toMatchObject({ code: 'legacy-format', severity: 'error' });
    expect(issue.message).toContain('.xlsx');
  });
});

describe('the kind of document', () => {
  it.each([
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml', 'word'],
    ['application/vnd.openxmlformats-officedocument.wordprocessingml.template.main+xml', 'word'],
    ['application/vnd.ms-word.document.macroEnabled.main+xml', 'word'],
    ['application/vnd.ms-word.template.macroEnabledTemplate.main+xml', 'word'],
    ['application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml', 'powerpoint'],
    ['application/vnd.openxmlformats-officedocument.presentationml.template.main+xml', 'powerpoint'],
    ['application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml', 'powerpoint'],
    ['application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml', 'powerpoint'],
    ['application/vnd.ms-powerpoint.template.macroEnabled.main+xml', 'powerpoint'],
    ['application/vnd.ms-powerpoint.slideshow.macroEnabled.main+xml', 'powerpoint'],
    ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml', 'excel'],
    ['application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml', 'excel'],
    ['application/vnd.ms-excel.sheet.macroEnabled.main+xml', 'excel'],
    ['application/vnd.ms-excel.template.macroEnabled.main+xml', 'excel'],
  ])('comes from the main part of type %s', async (type, kind) => {
    const opened = await openPackage(await zipOf(skeleton('main/part.xml', type)), 'download');
    expect(opened.kind).toBe(kind);
    expect(opened.issues).toEqual([]);
  });

  it('comes from the content rather than the name when the two disagree', async () => {
    const sheet = skeleton('xl/workbook.xml', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml');
    expect((await openPackage(await zipOf(sheet), 'letter.docx')).kind).toBe('excel');
    expect((await openPackage(await zipOf(skeleton()), 'letter.doc')).kind).toBe('word');
  });

  it.each([
    ['a.docx', 'word'],
    ['a.DOTM', 'word'],
    ['a.pptx', 'powerpoint'],
    ['a.ppsx', 'powerpoint'],
    ['a.xlsx', 'excel'],
    ['a.xltm', 'excel'],
  ])('falls back to the extension of %s when the main part does not say', async (name, kind) => {
    const untyped = await zipOf(skeleton('main/part.xml', 'application/xml'));
    expect((await openPackage(untyped, name)).kind).toBe(kind);
    const unrelated = await zipOf(skeleton('main/part.xml', WORD_MAIN_TYPE, `${RELATIONSHIPS}/other`));
    expect((await openPackage(unrelated, name)).kind).toBe(kind);
  });

  it('is found in an ISO Strict package, which names the main part with another relationship type', async () => {
    const strict = skeleton('main/part.xml', WORD_MAIN_TYPE, 'http://purl.oclc.org/ooxml/officeDocument/relationships/officeDocument');
    expect((await openPackage(await zipOf(strict), 'download')).kind).toBe('word');
  });
});

describe('a signed package', () => {
  it('is opened with a warning that changing it breaks the signature', async () => {
    const parts = { ...skeleton(), 'word/document.xml': '<doc/>', '_xmlsignatures/sig1.xml': '<Signature/>' };
    const opened = await openPackage(await zipOf(parts), 'contract.docx');
    expect(opened.kind).toBe('word');
    expect(opened.issues).toEqual([
      { code: 'signed', severity: 'warning', message: expect.stringContaining('sign') },
    ]);
  });
});

describe('the package reader', () => {
  const types =
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="XML" ContentType="application/xml"/>' +
    '<Default Extension="png" ContentType="image/png"/>' +
    `<Override PartName="/word/document.xml" ContentType="${WORD_MAIN_TYPE}"/>` +
    '<Override PartName="/word/Styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';
  const documentRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    `<Relationship Id="rId1" Type="${RELATIONSHIPS}/image" Target="media/image1.png"/>` +
    `<Relationship Id="rId2" Type="${RELATIONSHIPS}/hyperlink" Target="https://acme.example/a%20b?x=1&amp;y=2" TargetMode="External"/>` +
    `<Relationship Id="rId3" Type="${RELATIONSHIPS}/customXml" Target="../customXml/item1.xml"/>` +
    `<Relationship Id="rId4" Type="${RELATIONSHIPS}/styles" Target="/word/styles.xml"/>` +
    '<Relationship Id="rId5" Type="http://purl.oclc.org/ooxml/officeDocument/relationships/extendedProperties" Target="./../docProps/app.xml"/>' +
    `<Relationship Id="rId6" Type="${RELATIONSHIPS}/header" Target="Header%201.XML"/>` +
    `<Relationship Id="rId7" Type="${RELATIONSHIPS}/footer" Target="footer7.xml"/>` +
    '</Relationships>';
  const parts = {
    ...skeleton(),
    '[Content_Types].xml': types,
    'word/document.xml': '<doc><p><t>Acme</t></p></doc>',
    'word/_rels/document.xml.rels': documentRels,
    'word/styles.xml': '<styles/>',
    'word/header 1.xml': '<hdr/>',
    'word/media/image1.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    'customXml/item1.xml': '<item/>',
    'docProps/app.xml': '<Properties/>',
  };

  it('lists the parts by their entry names', async () => {
    const pkg = await open(parts);
    expect(pkg.parts).toEqual(Object.keys(parts));
    expect(pkg.archive.entries.map((entry) => entry.name)).toEqual(Object.keys(parts));
  });

  it('gives a part its Override content type, or else the Default of its extension', async () => {
    const pkg = await open(parts);
    expect(pkg.contentType('word/document.xml')).toBe(WORD_MAIN_TYPE);
    expect(pkg.contentType('word/styles.xml')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml');
    expect(pkg.contentType('customXml/item1.xml')).toBe('application/xml');
    expect(pkg.contentType('word/media/image1.PNG')).toBe('image/png');
    expect(pkg.contentType('word/_rels/document.xml.rels')).toBe('application/vnd.openxmlformats-package.relationships+xml');
    expect(pkg.contentType('word/embeddings/sheet.bin')).toBeUndefined();
    expect(pkg.contentType('noextension')).toBeUndefined();
  });

  it('reads the XML of a part, and gives undefined for a part that is not there', async () => {
    const pkg = await open(parts);
    expect(await pkg.xml('word/document.xml')).toBe('<doc><p><t>Acme</t></p></doc>');
    expect(await pkg.xml('word/footer7.xml')).toBeUndefined();
    expect(await pkg.xml('word')).toBeUndefined();
  });

  it('resolves relationship targets to part names, and leaves external ones as written', async () => {
    const pkg = await open(parts);
    expect(await pkg.relationships('word/document.xml')).toEqual([
      { id: 'rId1', type: `${RELATIONSHIPS}/image`, target: 'word/media/image1.png', external: false },
      { id: 'rId2', type: `${RELATIONSHIPS}/hyperlink`, target: 'https://acme.example/a%20b?x=1&y=2', external: true },
      { id: 'rId3', type: `${RELATIONSHIPS}/customXml`, target: 'customXml/item1.xml', external: false },
      { id: 'rId4', type: `${RELATIONSHIPS}/styles`, target: 'word/styles.xml', external: false },
      { id: 'rId5', type: `${RELATIONSHIPS}/extended-properties`, target: 'docProps/app.xml', external: false },
      { id: 'rId6', type: `${RELATIONSHIPS}/header`, target: 'word/header 1.xml', external: false },
      { id: 'rId7', type: `${RELATIONSHIPS}/footer`, target: 'word/footer7.xml', external: false },
    ]);
  });

  it('reads the relationships of the package itself, and none for a part without any', async () => {
    const pkg = await open(parts);
    expect(await pkg.relationships('')).toEqual([
      { id: 'rId1', type: OFFICE_DOCUMENT_TYPE, target: 'word/document.xml', external: false },
    ]);
    expect(await pkg.relationships('word/styles.xml')).toEqual([]);
    expect(await pkg.relationships('word/nothing.xml')).toEqual([]);
  });

  it('hands every caller its own list of relationships', async () => {
    const pkg = await open(parts);
    (await pkg.relationships('word/document.xml')).length = 0;
    expect(await pkg.relationships('word/document.xml')).toHaveLength(7);
  });

  it('rejects when a relationships part is not well-formed', async () => {
    const pkg = await open({ ...parts, 'word/_rels/document.xml.rels': '<Relationships><Relationship' });
    await expect(pkg.relationships('word/document.xml')).rejects.toMatchObject({ code: 'xml-syntax' });
  });

  it('finds a part whatever the case of its name, with or without a leading slash or percent-encoding', async () => {
    const pkg = await open(parts);
    expect(pkg.entryName('word/document.xml')).toBe('word/document.xml');
    expect(pkg.entryName('/Word/DOCUMENT.xml')).toBe('word/document.xml');
    expect(pkg.entryName('word/header%201.xml')).toBe('word/header 1.xml');
    expect(pkg.entryName('word/missing.xml')).toBeUndefined();
    expect(await pkg.xml('/WORD/Document.xml')).toBe('<doc><p><t>Acme</t></p></doc>');
    expect(pkg.contentType('/word/DOCUMENT.XML')).toBe(WORD_MAIN_TYPE);
  });

  it('encodes a part the way it was stored', async () => {
    const utf16 = new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x61, 0x00, 0x2f, 0x00, 0x3e, 0x00]);
    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x3c, 0x61, 0x2f, 0x3e]);
    const pkg = await open({ ...parts, 'customXml/item1.xml': utf16, 'customXml/item2.xml': utf8Bom });
    expect(await pkg.xml('customXml/item1.xml')).toBe('<a/>');
    expect(await pkg.xml('customXml/item2.xml')).toBe('<a/>');
    await pkg.xml('word/document.xml');
    expect(pkg.encode('customXml/item1.xml', '<a/>')).toEqual(utf16);
    expect(pkg.encode('customXml/item2.xml', '<a/>')).toEqual(utf8Bom);
    expect(pkg.encode('word/document.xml', '<é/>')).toEqual(new Uint8Array([0x3c, 0xc3, 0xa9, 0x2f, 0x3e]));
  });
});
