import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PdfProtectError, protectPdf, type PdfEncryption } from '../src/index';
import { handmadePdf, pageObjects, toBytes } from './helpers/handmade-pdf';
import { readWithPdfjs } from './helpers/oracles';

const ENCRYPTIONS: PdfEncryption[] = ['aes-256', 'aes-128'];
const PASSWORD = 'ABCDE1234F';

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(import.meta.dirname, 'fixtures', name)));
const asText = (bytes: Uint8Array): string => Buffer.from(bytes).toString('latin1');
const failure = (code: string): object => ({ name: 'PdfProtectError', code });

describe('what is refused', () => {
  it.each(ENCRYPTIONS)('an empty user password, with %s', async (encryption) => {
    const attempt = protectPdf(fixture('reportlab.pdf'), { userPassword: '', encryption });
    await expect(attempt).rejects.toBeInstanceOf(PdfProtectError);
    await expect(attempt).rejects.toMatchObject(failure('empty-password'));
  });

  it.each([
    ['no bytes at all', new Uint8Array(0)],
    ['a PNG image', Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13)],
    ['a ZIP archive, which is what a .docx is', toBytes('PK\u0003\u0004\u0014\u0000\u0006\u0000word/document.xml')],
    ['plain text', toBytes('Payslip for November 2026\nEmployee: Ramesh Kumar\n')],
    ['a PDF header that starts beyond the first 1024 bytes', toBytes(' '.repeat(2000) + asText(fixture('pdf-lib.pdf')))],
  ])('%s, as not a PDF', async (_, bytes) => {
    await expect(protectPdf(bytes, { userPassword: PASSWORD })).rejects.toMatchObject(failure('not-pdf'));
  });

  it.each([
    'encrypted-aes-256.pdf',
    'encrypted-aes-128-object-streams.pdf',
    // RC4 with an empty user password opens without a prompt, and is encrypted all the same.
    'encrypted-rc4-no-prompt.pdf',
  ])('%s, as already encrypted', async (name) => {
    await expect(protectPdf(fixture(name), { userPassword: PASSWORD })).rejects.toMatchObject(failure('already-encrypted'));
  });

  it.each([
    ['a file cut off in the middle', fixture('reportlab.pdf').subarray(0, 15000)],
    ['a file cut off inside an object stream', fixture('pdf-lib.pdf').subarray(0, 900)],
    ['a header with nothing behind it', toBytes('%PDF-1.7\n')],
    ['a header followed by noise', toBytes('%PDF-1.4\n' + 'lorem ipsum 1 0 obj dolor << sit '.repeat(40))],
  ])('%s, as damaged', async (_, bytes) => {
    await expect(protectPdf(bytes, { userPassword: PASSWORD })).rejects.toMatchObject(failure('damaged'));
  });
});

describe('passwords', () => {
  it.each(ENCRYPTIONS)('every printable ASCII character is accepted and opens the file, with %s', async (encryption) => {
    const input = fixture('pdf-lib.pdf');
    for (const userPassword of ['ABCDE1234F', '01/04/1990', ' leading and trailing space ', `!"#$%&'()*+,-./:;<=>?@[\\]^_\`{|}~`]) {
      const output = await protectPdf(input, { userPassword, encryption });
      expect(await readWithPdfjs(output, userPassword)).toMatchObject({ pages: 2 });
      expect(await readWithPdfjs(output, `x${userPassword}`)).toBe('locked');
    }
  });

  it.each(ENCRYPTIONS)('anything readers could encode differently is refused, with %s', async (encryption) => {
    const unsafe = [
      'Zo\u00eb#2026',
      '\u092a\u093e\u0938\u0935\u0930\u094d\u0921123',
      '\uff21\uff22\uff23\uff11\uff12\uff13',
      'ABCDE\u00a01234F',
      'ABCDE1234F\t',
      'ABCDE1234F\n',
      'ABCDE\u200b1234F',
      '\u20b9500',
    ];
    for (const userPassword of unsafe) {
      await expect(protectPdf(fixture('pdf-lib.pdf'), { userPassword, encryption })).rejects.toMatchObject(
        failure('unsupported-password'),
      );
    }
    const withOwner = protectPdf(fixture('pdf-lib.pdf'), { userPassword: PASSWORD, ownerPassword: 'cl\u00e9', encryption });
    await expect(withOwner).rejects.toMatchObject({
      code: 'unsupported-password',
      message: expect.stringContaining('owner password'),
    });
  });

  it('AES-256 takes 127 characters and refuses 128, which readers would cut off differently', async () => {
    const input = fixture('pdf-lib.pdf');
    const longest = 'Ab3'.repeat(42) + 'x';
    expect(await readWithPdfjs(await protectPdf(input, { userPassword: longest }), longest)).toMatchObject({ pages: 2 });
    await expect(protectPdf(input, { userPassword: longest + 'y' })).rejects.toMatchObject(
      failure('unsupported-password'),
    );
  });

  it('AES-128 counts the first 32 characters of a longer password', async () => {
    const userPassword = 'Ab3'.repeat(14);
    const output = await protectPdf(fixture('pdf-lib.pdf'), { userPassword, encryption: 'aes-128' });
    expect(await readWithPdfjs(output, userPassword)).toMatchObject({ pages: 2 });
    expect(await readWithPdfjs(output, userPassword.slice(0, 32))).toMatchObject({ pages: 2 });
    expect(await readWithPdfjs(output, userPassword.slice(0, 31))).toBe('locked');
  });

  it.each(ENCRYPTIONS)('an empty owner password counts as none, so the file still needs its password, with %s', async (encryption) => {
    const output = await protectPdf(fixture('pdf-lib.pdf'), { userPassword: PASSWORD, ownerPassword: '', encryption });
    expect(await readWithPdfjs(output)).toBe('locked');
    expect(await readWithPdfjs(output, '')).toBe('locked');
    expect(await readWithPdfjs(output, PASSWORD)).toMatchObject({ pages: 2 });
  });
});

describe('the protected file', () => {
  it.each(ENCRYPTIONS)('shows none of the original strings or streams, with %s', async (encryption) => {
    const input = fixture('form-outlines.pdf');
    const secrets = ['Ramesh Kumar', 'example.com/payroll', 'Parentheses', 'form, outline, link'];
    for (const secret of secrets) expect(asText(input)).toContain(secret);
    const output = asText(await protectPdf(input, { userPassword: PASSWORD, encryption }));
    for (const secret of secrets) expect(output).not.toContain(secret);
    expect(output).not.toContain(PASSWORD);

    // The fixture's page text is compressed; this page's is not.
    const uncompressed = handmadePdf(pageObjects('Net pay 46,050.00 for EMP0004'));
    expect(asText(uncompressed)).toContain('Net pay 46,050.00');
    expect(asText(await protectPdf(uncompressed, { userPassword: PASSWORD, encryption }))).not.toContain('Net pay');
  });

  it.each(ENCRYPTIONS)('gets new keys, salts, initialisation vectors and document ID on every call, with %s', async (encryption) => {
    const input = fixture('form-outlines.pdf');
    const [first, second] = await Promise.all([
      protectPdf(input, { userPassword: PASSWORD, encryption }),
      protectPdf(input, { userPassword: PASSWORD, encryption }),
    ]);
    const hexStrings = (bytes: Uint8Array): string[] => asText(bytes).match(/<[0-9a-f]{32,}>/g) ?? [];
    const [one, other] = [hexStrings(first), hexStrings(second)];
    // Every encrypted string, /O, /U and the two halves of /ID: all present, none repeated across runs.
    expect(one.length).toBeGreaterThan(20);
    expect(other).toHaveLength(one.length);
    expect(one.filter((hex) => other.includes(hex))).toEqual([]);
    const id = (bytes: Uint8Array): string | undefined => /\/ID \[ <([0-9a-f]{32})> <\1> \]/.exec(asText(bytes))?.[1];
    expect(id(first)).toBeDefined();
    expect(id(second)).toBeDefined();
    expect(id(first)).not.toBe(id(second));
  });

  it('leaves the input untouched and has a buffer of its own that survives postMessage', async () => {
    const input = fixture('qpdf-object-streams.pdf');
    const copy = input.slice();
    const output = await protectPdf(input, { userPassword: PASSWORD });
    expect(input).toEqual(copy);
    expect(output).toBeInstanceOf(Uint8Array);
    expect(output.buffer).not.toBe(input.buffer);
    expect(output.byteLength).toBe(output.buffer.byteLength);
    expect(structuredClone(output)).toEqual(output);
  });

  it('is found even when stray bytes come before the header', async () => {
    const input = fixture('reportlab.pdf');
    const prefixed = new Uint8Array(300 + input.length);
    prefixed.set(toBytes('HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\n\r\n'));
    prefixed.set(input, 300);
    const expected = await readWithPdfjs(input);
    expect(await readWithPdfjs(await protectPdf(prefixed, { userPassword: PASSWORD }), PASSWORD)).toEqual(expected);
  });

  it.each([
    ['startxref points nowhere', (text: string) => text.replace(/startxref\n\d+/, 'startxref\n7')],
    ['every offset in the table is wrong', (text: string) => text.replace(/\n(\d{10}) 00000 n/g, '\n0000099999 00000 n')],
    ['the table was lost and only the trailer remains', (text: string) => text.replace(/xref\n0 \d+\n(?:\d{10} \d{5} [nf] \n)+/, '')],
  ])('is rebuilt by scanning for objects when %s', async (_, damage) => {
    const input = fixture('form-outlines.pdf');
    const damaged = toBytes(damage(asText(input)));
    expect(damaged).not.toEqual(input);
    const output = await protectPdf(damaged, { userPassword: PASSWORD });
    expect(await readWithPdfjs(output, PASSWORD)).toEqual(await readWithPdfjs(input));
    expect(await readWithPdfjs(output)).toBe('locked');
  });
});
