import { describe, expect, it, vi } from 'vitest';
import { analysePayslips, readPayrollPdf } from '../src/index';
import { analysePdf, buildFromPdf, listOf, loadPayroll, pdfOfPages } from './support';
import type { PdfOrder } from './support';

function buildRequest(): PdfOrder {
  const { pdf, list, pages } = loadPayroll('two-page');
  return { pdf, list, assignment: pages, fileName: '{id}', period: '' };
}

/** Three hundred one-line payslips: enough work that an abort has to arrive in the middle of it. */
async function longPayroll(): Promise<{ pdf: Blob; list: ReturnType<typeof listOf> }> {
  const people = Array.from({ length: 300 }, (_, index) => [`EMP${index + 1000}`, `Employee ${index}`] as const);
  return { pdf: await pdfOfPages(people.map(([id]) => [`Employee ID: ${id}`, 'Net pay 30,000.00'])), list: listOf(people) };
}

describe('progress', () => {
  it('counts the pages of the PDF while it is read, and those of the job while they are matched', async () => {
    const { pdf, list } = loadPayroll('two-page');
    const seen: [number, number][] = [];

    await analysePdf({ pdf, list }, { onProgress: (done, total) => seen.push([done, total]) });

    expect(seen).toEqual(Array.from({ length: 24 }, (_, index) => [index + 1, 24]));

    const files = [{ name: 'a.pdf', reading: await readPayrollPdf(pdf) }, { name: 'b.pdf', reading: await readPayrollPdf(pdf) }];
    seen.length = 0;
    await analysePayslips({ files, list }, { onProgress: (done, total) => seen.push([done, total]) });
    expect(seen).toEqual(Array.from({ length: 48 }, (_, index) => [index + 1, 48]));
  });

  it('counts the files written while building', async () => {
    const seen: [number, number][] = [];

    await buildFromPdf(buildRequest(), { onProgress: (done, total) => seen.push([done, total]) });

    expect(seen).toEqual(Array.from({ length: 12 }, (_, index) => [index + 1, 12]));
  });
});

describe('cancelling', () => {
  it('does not start when the signal is already aborted', async () => {
    const { pdf, list } = loadPayroll('plain');
    const signal = AbortSignal.abort();
    const onProgress = vi.fn();

    await expect(analysePdf({ pdf, list }, { signal, onProgress })).rejects.toMatchObject({ name: 'AbortError' });
    await expect(buildFromPdf(buildRequest(), { signal, onProgress })).rejects.toMatchObject({ name: 'AbortError' });
    expect(onProgress).not.toHaveBeenCalled();
  });

  it('stops analysing at the next page and rejects with the reason given', async () => {
    const { pdf, list } = loadPayroll('two-page');
    const controller = new AbortController();
    const reason = new Error('The visitor chose another file');
    const seen: number[] = [];

    const analysis = analysePdf(
      { pdf, list },
      {
        signal: controller.signal,
        onProgress: (done) => {
          seen.push(done);
          if (done === 5) controller.abort(reason);
        },
      },
    );

    await expect(analysis).rejects.toBe(reason);
    expect(seen).toEqual([1, 2, 3, 4, 5]);
  });

  it.each([
    ['before any of its pages', () => loadPayroll('plain').pdf],
    ['before it is opened, which would find it damaged', () => new Blob(['%PDF-1.7 cut short'])],
  ])('takes a stop while a file is read whole, %s', async (_when, file) => {
    const pdf = file();
    const controller = new AbortController();
    const digest = vi.spyOn(crypto.subtle, 'digest').mockImplementation(async () => {
      controller.abort();
      return new ArrayBuffer(32);
    });
    const onProgress = vi.fn();

    await expect(readPayrollPdf(pdf, { signal: controller.signal, onProgress })).rejects.toMatchObject({ name: 'AbortError' });
    expect(onProgress).not.toHaveBeenCalled();
    digest.mockRestore();
  });

  it('stops matching at the next page', async () => {
    const { pdf, list } = loadPayroll('two-page');
    const files = [{ name: 'payroll.pdf', reading: await readPayrollPdf(pdf) }];
    const controller = new AbortController();
    const seen: number[] = [];
    const onProgress = (done: number): void => {
      seen.push(done);
      if (done === 3) controller.abort();
    };

    await expect(analysePayslips({ files, list }, { signal: controller.signal, onProgress })).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen).toEqual([1, 2, 3]);
  });

  it('stops as well after the pages were matched, while whose each is gets decided', async () => {
    const { pdf, list } = loadPayroll('two-page');
    const files = [{ name: 'payroll.pdf', reading: await readPayrollPdf(pdf) }];
    const controller = new AbortController();
    // Of the way, the first third is the matching of the pages.
    const onProgress = (done: number, total: number): void => {
      if (done === total - 1) controller.abort();
    };

    await expect(analysePayslips({ files, list }, { signal: controller.signal, onProgress })).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('stops building at the next file', async () => {
    const controller = new AbortController();
    const seen: number[] = [];

    const build = buildFromPdf(buildRequest(), {
      signal: controller.signal,
      onProgress: (done) => {
        seen.push(done);
        if (done === 3) controller.abort();
      },
    });

    await expect(build).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen).toEqual([1, 2, 3]);
  });

  it('notices an abort that arrives as a separate task, as a message to a worker does', async () => {
    const { pdf, list } = await longPayroll();
    const controller = new AbortController();
    let pagesRead = 0;
    // A timer callback is a task of its own: it only runs if the reading gives way to the event loop.
    setTimeout(() => controller.abort(), 0);

    const analysis = analysePdf({ pdf, list }, { signal: controller.signal, onProgress: (done) => (pagesRead = done) });

    await expect(analysis).rejects.toMatchObject({ name: 'AbortError' });
    expect(pagesRead).toBeLessThan(300);
  });

  it('notices an abort that arrives as a separate task while building', async () => {
    const { pdf, list } = await longPayroll();
    const controller = new AbortController();
    let filesWritten = 0;
    setTimeout(() => controller.abort(), 0);

    const build = buildFromPdf(
      { pdf, list, assignment: list.rows.map((_, row) => row), fileName: '{id}', period: '' },
      { signal: controller.signal, onProgress: (done) => (filesWritten = done) },
    );

    await expect(build).rejects.toMatchObject({ name: 'AbortError' });
    expect(filesWritten).toBeLessThan(300);
  });
});
