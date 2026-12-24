/**
 * What the site's payslip worker comes down to: the two calls of the public API behind a message
 * handler. worker.test.ts bundles this file and runs it in a real browser worker.
 */
import { analysePayslips, buildPayslips } from '../src/index';
import type { EmployeeList } from '../src/index';

export type ToWorker = { type: 'run'; pdf: Blob; list: EmployeeList; passwordColumn: number } | { type: 'cancel' };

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
  const { pdf, list, passwordColumn } = data;
  const started = performance.now();
  (async () => {
    const analysis = await analysePayslips(
      { pdf, list },
      { signal, onProgress: (done, total) => self.postMessage({ type: 'page', done, total }) },
    );
    const analysed = performance.now();
    const built = await buildPayslips(
      {
        pdf,
        list,
        assignment: analysis.pages.map((page) => page.employee),
        fileName: '{id}.pdf',
        period: analysis.period?.label ?? '',
        protection: { passwordColumn, encryption: 'aes-256' },
      },
      { signal },
    );
    self.postMessage({
      type: 'done',
      analysis,
      built,
      analyseMs: analysed - started,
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
