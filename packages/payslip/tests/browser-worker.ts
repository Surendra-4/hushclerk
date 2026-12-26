/**
 * What the site's payslip worker comes down to: the three calls of the public API behind a message
 * handler. worker.test.ts bundles this file and runs it in a real browser worker.
 */
import { analysePayslips, buildPayslips, readPayrollPdf } from '../src/index';
import type { EmployeeList } from '../src/index';

export type ToWorker = { type: 'run'; pdfs: { name: string; pdf: Blob }[]; list: EmployeeList; passwordColumn: number } | { type: 'cancel' };

let controller: AbortController | undefined;

// Counts the workers started from inside this one. pdf.js is meant to start none.
let workersStarted = 0;
self.Worker = class extends Worker {
  constructor(script: string | URL, options?: WorkerOptions) {
    workersStarted += 1;
    super(script, options);
  }
};

self.addEventListener('message', ({ data }: MessageEvent<ToWorker>) => {
  if (data.type === 'cancel') {
    controller?.abort();
    return;
  }
  controller = new AbortController();
  const { signal } = controller;
  const { pdfs, list, passwordColumn } = data;
  const started = performance.now();
  (async () => {
    const files = [];
    for (const { name, pdf } of pdfs) {
      const onProgress = (done: number, total: number): void => self.postMessage({ type: 'page', done, total });
      files.push({ name, reading: await readPayrollPdf(pdf, { signal, onProgress }) });
    }
    const read = performance.now();
    const analysis = await analysePayslips({ files, list }, { signal });
    const analysed = performance.now();
    const built = await buildPayslips(
      {
        files: analysis.files.map((file, index) => ({ ...file, pdf: pdfs[index].pdf })),
        list,
        assignment: analysis.pages.map((page) => page.employee),
        fileName: '{id}.pdf',
        period: files[0].reading.periods.at(0)?.label ?? '',
        protection: { passwordColumn, encryption: 'aes-256' },
      },
      { signal },
    );
    self.postMessage({
      type: 'done',
      analysis,
      built,
      periods: files.map(({ reading }) => reading.periods),
      readMs: read - started,
      analyseMs: analysed - read,
      buildMs: performance.now() - analysed,
      // Every URL this worker fetched: there must be none.
      fetched: performance.getEntriesByType('resource').map((entry) => entry.name),
      workersStarted,
    });
  })().catch((error: unknown) => {
    const { name, message } = error instanceof Error ? error : new Error(String(error));
    self.postMessage({ type: 'failed', name, message });
  });
});
