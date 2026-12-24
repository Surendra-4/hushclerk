/**
 * The acceptance test: files from many producers are protected, and other PDF software decides
 * whether the result is right. Needs qpdf, poppler and the project's Python venv, as on the dev
 * server; each group is skipped where its software is missing.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { protectPdf, type PdfEncryption } from '../src/index';
import {
  documentDifferences,
  hasCommand,
  hasPythonReader,
  pdftotext,
  qpdf,
  qpdfEncryption,
  readAllWith,
  readWithPdfjs,
  renderPages,
  type PythonReader,
  type Seen,
} from './helpers/oracles';

const FIXTURES = join(import.meta.dirname, 'fixtures');
/** Each file was written by different software or exercises a different file structure; see scripts/make-fixtures.sh. */
const FILES = [
  'reportlab.pdf',
  'libreoffice.pdf',
  'libreoffice-pdfa.pdf',
  'chromium.pdf',
  'pdf-lib.pdf',
  'pdf-lib-plain.pdf',
  'qpdf-linearized.pdf',
  'qpdf-object-streams.pdf',
  'qpdf-linearized-object-streams.pdf',
  'qpdf-version-2.pdf',
  'form-outlines.pdf',
  'images.pdf',
  'incremental.pdf',
];
const ENCRYPTIONS: PdfEncryption[] = ['aes-256', 'aes-128'];
const PASSWORD = 'ABCDE1234F';
const WRONG_PASSWORD = 'ABCDE1234G';
/** For a hook that runs another program over every case: seconds on a quiet machine, far more on a busy one. */
const READER_TIMEOUT = 120_000;
const EVERYTHING_ALLOWED = {
  accessibility: true,
  extract: true,
  modify: true,
  modifyannotations: true,
  modifyassembly: true,
  modifyforms: true,
  modifyother: true,
  printhigh: true,
  printlow: true,
};

const work = mkdtempSync(join(tmpdir(), 'pdf-protect-interop-'));
const cases = ENCRYPTIONS.flatMap((encryption) =>
  FILES.map((file) => ({
    encryption,
    file,
    original: join(FIXTURES, file),
    target: join(work, `${encryption}-${file}`),
  })),
);

beforeAll(async () => {
  for (const { encryption, original, target } of cases) {
    const input = new Uint8Array(readFileSync(original));
    writeFileSync(target, await protectPdf(input, { userPassword: PASSWORD, encryption }));
  }
});

afterAll(() => {
  rmSync(work, { recursive: true, force: true });
});

describe.skipIf(!hasCommand('qpdf'))('qpdf', () => {
  it.each(cases)('$encryption $file: passes its check with the password and is refused without', ({ target }) => {
    expect(qpdf(`--password=${PASSWORD}`, '--check', target)).toMatchObject({ status: 0, stderr: '' });
    expect(qpdf('--check', target)).toMatchObject({ status: 2, stderr: expect.stringContaining('invalid password') });
    expect(qpdf(`--password=${WRONG_PASSWORD}`, '--check', target)).toMatchObject({
      status: 2,
      stderr: expect.stringContaining('invalid password'),
    });
  });

  it.each(cases)('$encryption $file: is reported with that algorithm, key length and every permission', ({ encryption, target }) => {
    const parameters =
      encryption === 'aes-256'
        ? { V: 5, R: 6, bits: 256, method: 'AESv3', streammethod: 'AESv3', stringmethod: 'AESv3', P: -4 }
        : { V: 4, R: 4, bits: 128, method: 'AESv2', streammethod: 'AESv2', stringmethod: 'AESv2', P: -4 };
    expect(qpdfEncryption(target, PASSWORD)).toMatchObject({
      encrypted: true,
      userpasswordmatched: true,
      ownerpasswordmatched: false,
      parameters,
      capabilities: EVERYTHING_ALLOWED,
    });
  });

  it.each(cases)('$encryption $file: decrypts to the same document, object for object', ({ original, target }) => {
    expect(documentDifferences(original, target, PASSWORD)).toEqual([]);
  });

  it.each(cases)('$encryption $file: decrypts to a file with the same pages and text', ({ encryption, file, original, target }) => {
    const decrypted = join(work, `decrypted-${encryption}-${file}`);
    expect(qpdf(`--password=${PASSWORD}`, '--decrypt', target, decrypted).status).toBe(0);
    expect(qpdf('--show-npages', decrypted).stdout).toBe(qpdf('--show-npages', original).stdout);
    expect(pdftotext(decrypted).stdout).toBe(pdftotext(original).stdout);
  });
});

describe.skipIf(!hasCommand('pdftotext'))('poppler', () => {
  it.each(cases)('$encryption $file: extracts the original text with the password and nothing without', ({ original, target }) => {
    const expected = pdftotext(original);
    expect(expected.stdout).not.toBe('');
    expect(pdftotext(target, PASSWORD)).toEqual(expected);
    expect(pdftotext(target)).toMatchObject({ status: 1, stdout: '', stderr: expect.stringContaining('Incorrect password') });
    expect(pdftotext(target, WRONG_PASSWORD)).toMatchObject({ status: 1, stdout: '' });
  });

  it.each(cases)('$encryption $file: renders every page as before', ({ encryption, file, original, target }) => {
    const [before, after] = ['before', 'after'].map((name) => join(work, `${name}-${encryption}-${file}`));
    mkdirSync(before);
    mkdirSync(after);
    const expected = renderPages(original, before);
    expect(expected.length).toBeGreaterThan(0);
    expect(renderPages(target, after, PASSWORD)).toEqual(expected);
  });
});

describe.each<PythonReader>(['pypdf', 'pdfium', 'mupdf', 'pdfminer'])('%s', (reader) => {
  let originals: Seen[];
  let withPassword: Seen[];
  let withoutPassword: Seen[];
  let withWrongPassword: Seen[];

  beforeAll(() => {
    if (!hasPythonReader(reader)) return;
    const seen = readAllWith(reader, [
      ...cases.map(({ original }) => ({ file: original })),
      ...cases.map(({ target }) => ({ file: target, password: PASSWORD })),
      ...cases.map(({ target }) => ({ file: target })),
      ...cases.map(({ target }) => ({ file: target, password: WRONG_PASSWORD })),
    ]);
    [originals, withPassword, withoutPassword, withWrongPassword] = [0, 1, 2, 3].map((part) =>
      seen.slice(part * cases.length, (part + 1) * cases.length),
    );
  }, READER_TIMEOUT);

  it.skipIf(!hasPythonReader(reader)).each(cases.map((testCase, index) => ({ ...testCase, index })))(
    '$encryption $file: reads as the original with the password and not at all without',
    ({ index }) => {
      expect(originals[index]).not.toBe('locked');
      expect(withPassword[index]).toEqual(originals[index]);
      expect(withoutPassword[index]).toBe('locked');
      expect(withWrongPassword[index]).toBe('locked');
    },
  );
});

describe('pdf.js', () => {
  it.each(cases)('$encryption $file: reads as the original with the password and asks for one without', async ({ original, target }) => {
    const expected = await readWithPdfjs(new Uint8Array(readFileSync(original)));
    const protectedPdf = new Uint8Array(readFileSync(target));
    expect(expected).not.toBe('locked');
    expect(await readWithPdfjs(protectedPdf, PASSWORD)).toEqual(expected);
    expect(await readWithPdfjs(protectedPdf)).toBe('locked');
    expect(await readWithPdfjs(protectedPdf, WRONG_PASSWORD)).toBe('locked');
  });
});
