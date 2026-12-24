/**
 * File structures and syntax that the producer fixtures do not contain, written by hand, and the
 * options of protectPdf. qpdf is the judge throughout, so the file is skipped where qpdf is missing.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { protectPdf, type PdfEncryption, type ProtectOptions } from '../src/index';
import { handmadePdf, layOut, pageObjects, stream, toBytes, type HandmadeObject } from './helpers/handmade-pdf';
import { documentDifferences, hasCommand, qpdf, qpdfEncryption, qpdfObjects, readWithPdfjs } from './helpers/oracles';

const ENCRYPTIONS: PdfEncryption[] = ['aes-256', 'aes-128'];
const PASSWORD = 'ABCDE1234F';
const work = mkdtempSync(join(tmpdir(), 'pdf-protect-structure-'));
let serial = 0;

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', name)));
const asText = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');

/** Writes the input and its protected copy to disk, where qpdf can read them. */
async function protectToFiles(input: Uint8Array, options: ProtectOptions): Promise<{ original: string; target: string; output: Uint8Array }> {
  const original = join(work, `${++serial}-original.pdf`);
  const target = join(work, `${serial}-protected.pdf`);
  const output = await protectPdf(input, options);
  writeFileSync(original, input);
  writeFileSync(target, output);
  return { original, target, output };
}

afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

describe.skipIf(!hasCommand('qpdf'))('hand-written files', () => {
  const lengthHeldElsewhere = 'BT /F1 9 Tf 20 100 Td (its length is another object) Tj ET';
  const syntax: HandmadeObject[] = [
    ...pageObjects('Hand-written syntax'),
    {
      number: 6,
      body: [
        '<<',
        '/Title (Nested \\(escaped\\) and (balanced (parentheses)) and a backslash \\\\)',
        '/Author (octal \\101\\102\\7\\0053, then \\n \\r \\t \\b \\f and an unknown \\q escape)',
        '/Subject (a line\\\ncontinued, a bare\rreturn and a\r\npair)',
        '/Keywords <48 65 6C6c 6F2>',
        '/Empty () /EmptyHex <> /Binary <00ff10fe>',
        '% a comment inside a dictionary, with (an unbalanced parenthesis',
        '/Name#20with#20escapes /Value#2Fwith#23escapes',
        '/Numbers [ +17 -.5 4.50 0003 ]',
        '/Mixed [ (a) <62> [ (c) << /K (d) >> ] null true false 7 2 R ]',
        '/Streams [ 8 0 R 10 0 R 11 0 R 12 0 R ] /Whole [ 13 0 R 14 0 R 15 0 R 16 0 R ]',
        '>>',
      ].join('\n'),
    },
    { number: 7, generation: 2, body: '<< /Note (in an object whose generation is 2) >>' },
    { number: 8, body: `<< /Length 9 0 R /Label (a string in a stream dictionary) >>\nstream\n${lengthHeldElsewhere}\nendstream` },
    { number: 9, body: String(lengthHeldElsewhere.length) },
    { number: 10, body: '<< /Length 5 >>\nstream\nBT (the declared length is too short) Tj ET\nendstream' },
    { number: 11, body: '<< /Length 22 >>\r\nstream\r\nBT (CR LF lines) Tj ET\r\nendstream' },
    { number: 12, body: '<< >>\nstream\nBT (no length at all) Tj ET\nendstream' },
    { number: 13, body: '(a string that is a whole object)' },
    { number: 14, body: '[ (first) <7365636f6e64> 3 ]' },
    { number: 15, body: 'null' },
    { number: 16, body: '' },
    // Numbers need not be consecutive.
    { number: 40, body: '<< /Far (a high object number after a gap) >>' },
  ];
  const syntaxPdf = handmadePdf(syntax, '/Root 1 0 R /Info 6 0 R /Extra 40 0 R');

  it.each(ENCRYPTIONS)('odd but legal syntax decrypts to the same objects, with %s', async (encryption) => {
    const { original, target } = await protectToFiles(syntaxPdf, { userPassword: PASSWORD, encryption });
    expect(qpdf(`--password=${PASSWORD}`, '--check', target)).toMatchObject({ status: 0, stderr: '' });
    expect(documentDifferences(original, target, PASSWORD)).toEqual([]);
    // qpdf prints a string as text ("u:") when it can and as hexadecimal bytes ("b:") otherwise.
    const author = 'octal AB\u0007\u00053, then \n \r \t \b \f and an unknown q escape';
    expect(qpdfObjects(target, PASSWORD)['obj:6 0 R'].value).toMatchObject({
      '/Title': 'u:Nested (escaped) and (balanced (parentheses)) and a backslash \\',
      '/Author': `b:${Buffer.from(author, 'latin1').toString('hex')}`,
      '/Subject': 'u:a linecontinued, a bare\nreturn and a\npair',
      '/Keywords': 'u:Hello ',
      '/Binary': 'b:00ff10fe',
      '/Name with escapes': '/Value/with#escapes',
      '/Numbers': [17, -0.5, 4.5, 3],
    });
    expect(qpdfObjects(target, PASSWORD)['obj:40 0 R'].value).toEqual({ '/Far': 'u:a high object number after a gap' });
  });

  it.each(ENCRYPTIONS)('a signature keeps its /Contents in the clear, as the standard requires, with %s', async (encryption) => {
    const signed: HandmadeObject[] = [
      ...pageObjects('Signed'),
      { number: 1, body: '<< /Type /Catalog /Pages 2 0 R /AcroForm << /Fields [ 7 0 R ] /SigFlags 3 >> >>' },
      {
        number: 6,
        body: '<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /ByteRange [ 0 100 200 300 ] /Contents <3082010A0282010100C0FFEE> /Reason (Approved by payroll) >>',
      },
      { number: 7, body: '<< /FT /Sig /T (Signature1) /V 6 0 R >>' },
    ];
    const { original, target, output } = await protectToFiles(handmadePdf(signed), { userPassword: PASSWORD, encryption });
    expect(asText(output)).toContain('/Contents <3082010a0282010100c0ffee>');
    expect(asText(output)).not.toContain('Approved by payroll');
    expect(documentDifferences(original, target, PASSWORD)).toEqual([]);
  });

  it.each(ENCRYPTIONS)('document information written inside the trailer, where nothing is encrypted, is moved out of it, with %s', async (encryption) => {
    const input = handmadePdf(pageObjects('Information'), '/Root 1 0 R /Info << /Title (Payslip of Ramesh Kumar) >>');
    const { original, target, output } = await protectToFiles(input, { userPassword: PASSWORD, encryption });
    expect(asText(output)).not.toContain('Ramesh Kumar');
    expect(documentDifferences(original, target, PASSWORD)).toEqual([]);
    const objects = qpdfObjects(target, PASSWORD);
    const information = String((objects.trailer.value as Record<string, unknown>)['/Info']);
    expect(objects[`obj:${information}`].value).toEqual({ '/Title': 'u:Payslip of Ramesh Kumar' });
  });

  it.each(ENCRYPTIONS)('a reference to an object the file never defined still leads nowhere, with %s', async (encryption) => {
    // Numbers 6 and 9 do not exist. The dictionaries this adds must not take them.
    const objects = [...pageObjects('Dangling'), { number: 1, body: '<< /Type /Catalog /Pages 2 0 R /Metadata 6 0 R /Names 9 0 R >>' }];
    const { original, target, output } = await protectToFiles(handmadePdf(objects), { userPassword: PASSWORD, encryption });
    expect(asText(output)).toContain('/Metadata 6 0 R /Names 9 0 R');
    expect(asText(output)).toContain('/Encrypt 10 0 R');
    expect(documentDifferences(original, target, PASSWORD)).toEqual([]);
    expect(qpdfObjects(target, PASSWORD)).toMatchObject({ 'obj:6 0 R': { value: null }, 'obj:9 0 R': { value: null } });
  });

  it.each(ENCRYPTIONS)('a /Crypt filter left on a stream is dropped, so readers decrypt the stream, with %s', async (encryption) => {
    const deflated = asText(deflateSync(toBytes('BT /F1 14 Tf 20 150 Td (Compressed and marked Identity) Tj ET')));
    for (const [filter, data, text] of [
      ['/Filter /Crypt /DecodeParms << /Type /CryptFilterDecodeParms /Name /Identity >>', 'BT /F1 14 Tf 20 150 Td (Marked Identity) Tj ET', 'Marked Identity'],
      ['/Filter [ /Crypt /FlateDecode ] /DecodeParms [ << /Name /Identity >> null ]', deflated, 'Compressed and marked Identity'],
    ]) {
      const objects = [...pageObjects(''), { number: 4, body: stream(filter, data) }];
      const { target, output } = await protectToFiles(handmadePdf(objects), { userPassword: PASSWORD, encryption });
      expect(asText(output)).not.toContain('/Crypt');
      expect(qpdf(`--password=${PASSWORD}`, '--check', target)).toMatchObject({ status: 0, stderr: '' });
      expect(await readWithPdfjs(output, PASSWORD)).toMatchObject({ text: [text] });
    }
  });

  it.each(ENCRYPTIONS)('object and cross-reference streams may abbreviate their filter to /Fl, with %s', async (encryption) => {
    // Padded with blanks so that every offset in the file stays true.
    const abbreviated = toBytes(asText(fixture('pdf-lib.pdf')).replaceAll('/Filter /FlateDecode', '/Filter /Fl         '));
    expect(asText(abbreviated)).not.toContain('FlateDecode');
    const { original, target } = await protectToFiles(abbreviated, { userPassword: PASSWORD, encryption });
    expect(qpdf(`--password=${PASSWORD}`, '--check', target)).toMatchObject({ status: 0, stderr: '' });
    expect(documentDifferences(original, target, PASSWORD)).toEqual([]);
  });

  it.each(ENCRYPTIONS)('an object stream is searched by object number where the cross-reference index is off, with %s', async (encryption) => {
    // The stream's list of members starts with an entry for the stream itself, so every index in
    // the cross-reference data is one too low. qpdf goes by the numbers in the list.
    const members = [
      '<< /Type /Catalog /Pages 3 0 R >>',
      '<< /Type /Pages /Kids [ 4 0 R ] /Count 1 >>',
      '<< /Type /Page /Parent 3 0 R /MediaBox [ 0 0 400 200 ] /Contents 7 0 R /Resources << /Font << /F1 6 0 R >> >> >>',
      '[ /PDF /Text ]',
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ];
    const starts = members.map((_, index) => members.slice(0, index).join('\n').length + (index > 0 ? 1 : 0));
    const list = `1 0 ${starts.map((start, index) => `${index + 2} ${start}`).join(' ')} `;
    const { text, offsets } = layOut([
      { number: 1, body: stream(`/Type /ObjStm /N 6 /First ${list.length}`, list + members.join('\n')) },
      { number: 7, body: stream('', 'BT /F1 14 Tf 20 150 Td (Index off by one) Tj ET') },
    ]);
    const row = (type: number, second: number, third: number): string => String.fromCharCode(type, second >> 8, second & 255, third);
    const rows = [
      row(0, 0, 0),
      row(1, offsets.get(1) ?? 0, 0),
      ...members.map((_, index) => row(2, 1, index)),
      row(1, offsets.get(7) ?? 0, 0),
      row(1, text.length, 0),
    ].join('');
    const file = `${text}8 0 obj\n${stream('/Type /XRef /Size 9 /W [ 1 2 1 ] /Root 2 0 R', rows)}\nendobj\nstartxref\n${text.length}\n%%EOF\n`;

    for (const input of [file, file.replace(/startxref\n\d+/, 'startxref\n3')]) {
      const { target } = await protectToFiles(toBytes(input), { userPassword: PASSWORD, encryption });
      expect(qpdf(`--password=${PASSWORD}`, '--check', target)).toMatchObject({ status: 0, stderr: '' });
      const reference = join(work, 'index-off-by-one.pdf');
      writeFileSync(reference, toBytes(file));
      expect(documentDifferences(reference, target, PASSWORD)).toEqual([]);
    }
  });

  it.each(ENCRYPTIONS)('a hybrid file keeps the objects that only its cross-reference stream lists, with %s', async (encryption) => {
    // Object 6 exists only inside object stream 7; the table does not mention it, the stream at /XRefStm does.
    const { text, offsets } = layOut([
      ...pageObjects('Hybrid'),
      { number: 7, body: stream('/Type /ObjStm /N 1 /First 4', '6 0 << /Title (Hidden from old readers) >>') },
      { number: 8, body: stream('/Type /XRef /Size 9 /W [ 1 2 1 ] /Index [ 6 1 ]', '\u0002\u0000\u0007\u0000') },
    ]);
    const entry = (number: number): string => `${String(offsets.get(number)).padStart(10, '0')} 00000 n \n`;
    const table =
      `xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map(entry).join('')}7 2\n${entry(7)}${entry(8)}` +
      `trailer\n<< /Size 9 /Root 1 0 R /Info 6 0 R /XRefStm ${offsets.get(8)} >>\nstartxref\n${text.length}\n%%EOF\n`;
    const { original, target } = await protectToFiles(toBytes(text + table), { userPassword: PASSWORD, encryption });
    expect(qpdfObjects(original)['obj:6 0 R'].value).toEqual({ '/Title': 'u:Hidden from old readers' });
    expect(qpdf(`--password=${PASSWORD}`, '--check', target)).toMatchObject({ status: 0, stderr: '' });
    expect(documentDifferences(original, target, PASSWORD)).toEqual([]);
  });
});

describe.skipIf(!hasCommand('qpdf'))('version and structure of the result', () => {
  const catalogOf = (file: string): Record<string, unknown> => {
    const objects = qpdfObjects(file, PASSWORD);
    const root = String((objects.trailer.value as Record<string, unknown>)['/Root']);
    return objects[`obj:${root}`].value as Record<string, unknown>;
  };
  const level8 = { '/ADBE': { '/BaseVersion': '/1.7', '/ExtensionLevel': 8 } };

  it.each([
    // AES-256 is not in PDF 1.7 itself: the header rises to 1.7 and the catalog declares Adobe's extension level 8.
    ['reportlab.pdf', 'aes-256', '%PDF-1.7', level8],
    ['pdf-lib.pdf', 'aes-256', '%PDF-1.7', level8],
    ['qpdf-object-streams.pdf', 'aes-256', '%PDF-1.7', level8],
    ['qpdf-version-2.pdf', 'aes-256', '%PDF-2.0', undefined],
    // AES-128 came with PDF 1.6.
    ['reportlab.pdf', 'aes-128', '%PDF-1.6', undefined],
    ['libreoffice.pdf', 'aes-128', '%PDF-1.7', undefined],
    ['qpdf-version-2.pdf', 'aes-128', '%PDF-2.0', undefined],
  ] as const)('%s with %s starts %s', async (name, encryption, header, extensions) => {
    const { target, output } = await protectToFiles(fixture(name), { userPassword: PASSWORD, encryption });
    expect(asText(output.subarray(0, 8))).toBe(header);
    expect(catalogOf(target)['/Extensions']).toEqual(extensions);
  });

  it('an extension level already declared is raised, and other vendors’ extensions are kept', async () => {
    const declared = '/Extensions << /ADBE << /BaseVersion /1.7 /ExtensionLevel 3 >> /GTSm << /BaseVersion /1.7 /ExtensionLevel 1 >> >>';
    const objects = [...pageObjects('Extensions'), { number: 1, body: `<< /Type /Catalog /Pages 2 0 R ${declared} >>` }];
    const { target } = await protectToFiles(handmadePdf(objects), { userPassword: PASSWORD, encryption: 'aes-256' });
    expect(catalogOf(target)['/Extensions']).toEqual({ ...level8, '/GTSm': { '/BaseVersion': '/1.7', '/ExtensionLevel': 1 } });
  });

  it.each(ENCRYPTIONS)('a linearized file comes out as a plain one, without the dictionary that claimed otherwise, with %s', async (encryption) => {
    for (const name of ['qpdf-linearized.pdf', 'qpdf-linearized-object-streams.pdf']) {
      const input = fixture(name);
      const { original, target, output } = await protectToFiles(input, { userPassword: PASSWORD, encryption });
      expect(qpdf('--check', original).stdout).toContain('File is linearized');
      expect(qpdf(`--password=${PASSWORD}`, '--check', target).stdout).toContain('File is not linearized');
      expect(asText(input)).toContain('/Linearized');
      expect(asText(output)).not.toContain('/Linearized');
    }
  });

  it.each(ENCRYPTIONS)('object streams stay object streams and plain files stay plain, with %s', async (encryption) => {
    const compressed = asText(await protectPdf(fixture('pdf-lib.pdf'), { userPassword: PASSWORD, encryption }));
    expect(compressed).toContain('/ObjStm');
    expect(compressed).toContain('/Type /XRef');
    const plain = asText(await protectPdf(fixture('reportlab.pdf'), { userPassword: PASSWORD, encryption }));
    expect(plain).not.toContain('/ObjStm');
    expect(plain).toMatch(/\nxref\n0 \d+\n0000000000 65535 f \n/);
  });

  it.each(ENCRYPTIONS)('the cross-reference data is one run from object 0, with %s', async (encryption) => {
    for (const name of ['pdf-lib.pdf', 'qpdf-linearized-object-streams.pdf']) {
      const compressed = asText(await protectPdf(fixture(name), { userPassword: PASSWORD, encryption }));
      const size = /\/Size (\d+)/.exec(compressed)?.[1];
      expect(compressed).toContain(`/Index [ 0 ${size} ]`);
    }
    for (const name of ['reportlab.pdf', 'qpdf-linearized.pdf', 'incremental.pdf']) {
      const plain = asText(await protectPdf(fixture(name), { userPassword: PASSWORD, encryption }));
      const entries = plain.match(/\n\d{10} \d{5} [nf] (?=\n)/g) ?? [];
      expect(plain).toContain(`\nxref\n0 ${entries.length}\n`);
      expect(plain).toContain(`/Size ${entries.length} `);
    }
  });

  it('numbers that lie far apart get a run each, not a table of free entries', async () => {
    const objects = [...pageObjects('Sparse'), { number: 90000, body: '<< /Title (A very high object number) >>' }];
    const { original, target, output } = await protectToFiles(handmadePdf(objects, '/Root 1 0 R /Info 90000 0 R'), { userPassword: PASSWORD });
    expect(asText(output)).toMatch(/\nxref\n0 6\n(?:.{19}\n){6}90000 2\n/);
    expect(output.length).toBeLessThan(4000);
    expect(documentDifferences(original, target, PASSWORD)).toEqual([]);
  });
});

describe.skipIf(!hasCommand('qpdf'))('options', () => {
  const allowed = { printlow: true, printhigh: true, extract: true, accessibility: true, modifyother: true, modifyannotations: true, modifyforms: true, modifyassembly: true };
  const noChanges = { modifyother: false, modifyannotations: false, modifyforms: false, modifyassembly: false };

  it.each([
    [undefined, -4, allowed],
    [{ printing: true, copying: true, modifying: true }, -4, allowed],
    [{ printing: false }, -2056, { ...allowed, printlow: false, printhigh: false }],
    // Screen readers keep their access to the text when copying is denied.
    [{ copying: false }, -20, { ...allowed, extract: false }],
    [{ modifying: false }, -1324, { ...allowed, ...noChanges }],
    [{ printing: false, copying: false, modifying: false }, -3392, { ...noChanges, printlow: false, printhigh: false, extract: false, accessibility: true }],
  ])('allow %j gives /P %i', async (allow, permissions, capabilities) => {
    for (const encryption of ENCRYPTIONS) {
      const { target } = await protectToFiles(fixture('pdf-lib.pdf'), { userPassword: PASSWORD, encryption, allow });
      expect(qpdfEncryption(target, PASSWORD)).toMatchObject({ parameters: { P: permissions }, capabilities });
      expect(qpdf(`--password=${PASSWORD}`, '--check', target).status).toBe(0);
    }
  });

  it.each(ENCRYPTIONS)('an owner password opens the file with the restrictions lifted, with %s', async (encryption) => {
    const options = { userPassword: PASSWORD, ownerPassword: 'Payroll#2026', encryption, allow: { printing: false } };
    const { target, output } = await protectToFiles(fixture('form-outlines.pdf'), options);
    expect(qpdfEncryption(target, 'Payroll#2026')).toMatchObject({ ownerpasswordmatched: true });
    expect(qpdfEncryption(target, PASSWORD)).toMatchObject({ ownerpasswordmatched: false, userpasswordmatched: true });
    expect(qpdf('--password=Payroll#2027', '--check', target).status).toBe(2);
    expect(await readWithPdfjs(output, 'Payroll#2026')).toMatchObject({ pages: 3 });
  });

  it('AES-256 is the default', async () => {
    const { target } = await protectToFiles(fixture('pdf-lib.pdf'), { userPassword: PASSWORD });
    expect(qpdfEncryption(target, PASSWORD).parameters).toMatchObject({ R: 6, bits: 256, method: 'AESv3' });
  });
});
