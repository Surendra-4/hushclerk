import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPayslips, readPayrollPdf } from '../src/index';
import type { RunOptions } from '../src/index';
import { digestOf } from '../src/pdf-bytes';
import { openSplitSource } from '../src/split';
import { listOf, pdfOfPages, slip } from './support';

/**
 * What a build holds to the file it reads again, in a job of one PDF: there nothing looks at the file before it is
 * opened to be cut, as a look at all the files does in a job of several. And how it does where the browser has no
 * SHA-256 of its own.
 */
vi.mock('../src/split', async (importActual) => {
  const actual = await importActual<typeof import('../src/split')>();
  return { ...actual, openSplitSource: vi.fn(actual.openSplitSource) };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const PEOPLE = [
  ['EMP001', 'Ramesh Kumar'],
  ['EMP002', 'Priya Nair'],
  ['EMP003', 'Anil Sharma'],
] as const;
const payroll = (): Promise<Blob> => pdfOfPages([slip(PEOPLE[0]), slip(PEOPLE[1])]);
/** As many pages, of which the second is somebody else's. */
const another = (): Promise<Blob> => pdfOfPages([slip(PEOPLE[0]), slip(PEOPLE[2])]);

/** A split of the two pages as they were read, from `pdf`. */
const build = (pdf: Blob, digest: string, options?: RunOptions) =>
  buildPayslips(
    { files: [{ name: 'payroll.pdf', pageCount: 2, firstPage: 0, digest, pdf }], list: listOf(PEOPLE), assignment: [0, 1], fileName: '{id}', period: '' },
    options,
  );

describe('a build from one PDF', () => {
  it('takes the file as it was read', async () => {
    const pdf = await payroll();
    const { digest } = await readPayrollPdf(pdf);

    expect((await build(pdf, digest)).files).toHaveLength(2);
  });

  it('refuses it when another has been written in its place', async () => {
    const { digest } = await readPayrollPdf(await payroll());

    await expect(build(await another(), digest)).rejects.toMatchObject({ name: 'PayslipError', code: 'changed-file', files: [0] });
  });

  it('says that it has changed when it can be read no more', async () => {
    const pdf = await payroll();
    const { digest } = await readPayrollPdf(pdf);
    vi.spyOn(pdf, 'arrayBuffer').mockRejectedValue(new DOMException('gone', 'NotReadableError'));

    await expect(build(pdf, digest)).rejects.toMatchObject({ code: 'changed-file', files: [0] });
  });

  it('holds it to the very bytes its text was read from, where it changes while it is read', async () => {
    const first = await (await payroll()).arrayBuffer();
    const later = await (await another()).arrayBuffer();
    const expected = await digestOf(new Uint8Array(first.slice(0)));
    const pdf = new Blob([first]);
    const read = vi.spyOn(pdf, 'arrayBuffer').mockResolvedValueOnce(first.slice(0)).mockResolvedValue(later);

    const reading = await readPayrollPdf(pdf);

    expect(read).toHaveBeenCalledTimes(1);
    expect(reading.digest).toBe(expected);
    await expect(build(pdf, reading.digest)).rejects.toMatchObject({ code: 'changed-file' });
  });

  it('hears a stop that comes while the file is looked at, and does not open it', async () => {
    const pdf = await payroll();
    const { digest } = await readPayrollPdf(pdf);
    vi.mocked(openSplitSource).mockClear();
    const controller = new AbortController();
    const own = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'digest').mockImplementation(async (algorithm, data) => {
      controller.abort();
      return own(algorithm, data);
    });

    await expect(build(pdf, digest, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' });
    expect(openSplitSource).not.toHaveBeenCalled();
  });
});

describe('where the browser has no SHA-256 of its own, as on a page over plain http', () => {
  const withoutIt = (): void => {
    const own = crypto;
    vi.stubGlobal('crypto', { getRandomValues: own.getRandomValues.bind(own), randomUUID: own.randomUUID.bind(own) });
  };

  it('a file has the same digest', async () => {
    const lengths = [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000, 100_003];
    const files = lengths.map((length) => Uint8Array.from({ length }, (_, at) => (at * 31 + length) % 251));
    const expected = await Promise.all(files.map(digestOf));

    withoutIt();

    expect(crypto.subtle).toBeUndefined();
    expect(await Promise.all(files.map(digestOf))).toEqual(expected);
  });

  it('a PDF is read and split all the same', async () => {
    const pdf = await payroll();
    const { digest, texts } = await readPayrollPdf(pdf);

    withoutIt();
    const reading = await readPayrollPdf(pdf);

    expect(reading.digest).toBe(digest);
    expect(reading.texts).toEqual(texts);
    expect((await build(pdf, reading.digest)).files).toHaveLength(2);
    await expect(build(await another(), reading.digest)).rejects.toMatchObject({ code: 'changed-file' });
  });
});
