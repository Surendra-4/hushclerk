import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openZip } from '@odt/zip';
import { build } from 'esbuild';
import type { Browser, Page } from 'playwright';
import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BuildResult, PayPeriod, PayslipAnalysis } from '../src/index';
import type { ToWorker } from './browser-worker';
import { flagged, listOf, loadPayroll, pdfOfPages } from './support';

// The site is served over HTTPS too: a browser gives its own SHA-256 to nobody else.
const ORIGIN = 'https://payslip.test';
const HERE = path.dirname(fileURLToPath(import.meta.url));

/** What the page reports about one worker and one job. */
interface Outcome {
  /** The `type` of every message the worker sent, in order. */
  messages: string[];
  last: {
    type: string;
    name?: string;
    analysis?: PayslipAnalysis;
    periods?: PayPeriod[][];
    built?: Omit<BuildResult, 'zip'>;
    fetched?: string[];
    workersStarted?: number;
    done?: number;
  };
  /** The ZIP, as base64. */
  zip?: string;
}

describe.skipIf(!existsSync(chromium.executablePath()))('inside a Web Worker of a real browser', () => {
  let browser: Browser;
  let page: Page;
  const requested: string[] = [];
  const files = new Map<string, { body: Buffer | string; contentType: string }>();

  beforeAll(async () => {
    // One classic script, as a bundler's default worker output is: pdf.js and its parser inside.
    const bundle = await build({
      entryPoints: [path.join(HERE, 'browser-worker.ts')],
      bundle: true,
      format: 'iife',
      platform: 'browser',
      target: 'es2022',
      write: false,
      logLevel: 'silent',
    });
    files.set('/', { body: '<!doctype html><title>payslip worker</title>', contentType: 'text/html' });
    files.set('/worker.js', { body: bundle.outputFiles[0].text, contentType: 'text/javascript' });

    browser = await chromium.launch();
    const context = await browser.newContext();
    // Nothing is served from a real network: a request for anything but these files is refused
    // and shows up in `requested`.
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url());
      requested.push(url.href);
      const file = url.origin === ORIGIN ? files.get(url.pathname) : undefined;
      await (file === undefined ? route.abort() : route.fulfill(file));
    });
    page = await context.newPage();
    await page.goto(`${ORIGIN}/`);
  }, 120_000);

  afterAll(async () => {
    await browser.close();
  });

  /** Starts a fresh worker in the page, gives it one job and collects what it says. */
  async function runJob(job: {
    pdfPaths: string[];
    list: Extract<ToWorker, { type: 'run' }>['list'];
    passwordColumn: number;
    cancelAfterPages?: number;
  }): Promise<Outcome> {
    return page.evaluate(async ({ pdfPaths, list, passwordColumn, cancelAfterPages }) => {
      const pdfs: { name: string; pdf: Blob }[] = [];
      for (const path of pdfPaths) pdfs.push({ name: path.slice(1), pdf: await (await fetch(path)).blob() });
      const worker = new Worker('/worker.js');
      const messages: string[] = [];
      const last = await new Promise<Outcome['last'] & { built?: BuildResult }>((resolve) => {
        worker.onmessage = ({ data }) => {
          messages.push(data.type ?? JSON.stringify(data));
          if (data.type === 'page' && data.done === cancelAfterPages) worker.postMessage({ type: 'cancel' });
          if (data.type === 'done' || data.type === 'failed') resolve({ ...data, done: messages.length - 1 });
        };
        worker.onerror = (event) => resolve({ type: 'crashed', name: event.message });
        worker.postMessage({ type: 'run', pdfs, list, passwordColumn });
      });
      worker.terminate();
      if (last.built === undefined) return { messages, last };
      const { zip, ...built } = last.built;
      const bytes = new Uint8Array(await zip.arrayBuffer());
      let binary = '';
      for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
      return { messages, last: { ...last, built }, zip: btoa(binary) };
    }, job);
  }

  it('analyses and builds with no second worker, no stray message and no request', async () => {
    const payroll = loadPayroll('problems');
    files.set('/payroll.pdf', { body: await readFile(payroll.path), contentType: 'application/pdf' });
    requested.length = 0;

    const { messages, last, zip } = await runJob({
      pdfPaths: ['/payroll.pdf'],
      list: payroll.list,
      passwordColumn: payroll.passwordColumn,
    });

    // pdf.js, left alone, would have announced itself to the page with a message of its own.
    expect(messages).toEqual([...Array.from({ length: payroll.pages.length }, () => 'page'), 'done']);
    expect(last.analysis?.pages.map((entry) => entry.employee)).toEqual(payroll.pages);
    expect(last.analysis === undefined ? [] : flagged(last.analysis)).toEqual(payroll.problems);
    expect(last.periods?.[0]?.[0]).toEqual({ year: 2026, month: 11, label: 'Nov2026' });
    expect(last.fetched).toEqual([]);
    expect(last.workersStarted).toBe(0);
    expect(requested).toEqual([`${ORIGIN}/payroll.pdf`, `${ORIGIN}/worker.js`]);

    const archive = await openZip(new Blob([Buffer.from(zip ?? '', 'base64')]));
    expect(archive.entries.map((entry) => entry.name)).toEqual([
      '_summary.xlsx',
      ...(last.built?.files.map((file) => file.fileName) ?? []),
    ]);
    expect(last.built?.files.map((file) => file.employee)).toEqual([0, 1, 3, 5, 6, 8, 9, 10, 11]);
    expect(last.built?.files.every((file) => file.protected)).toBe(true);
  }, 120_000);

  it('stops when the page asks it to, in the middle of the work', async () => {
    const people = Array.from({ length: 400 }, (_, index) => [`EMP${index + 1000}`, `Employee ${index}`] as const);
    const pdf = await pdfOfPages(people.map(([id]) => [`Employee ID: ${id}`, 'Net pay 30,000.00']));
    files.set('/long.pdf', { body: Buffer.from(await pdf.arrayBuffer()), contentType: 'application/pdf' });

    const { last } = await runJob({ pdfPaths: ['/long.pdf'], list: listOf(people), passwordColumn: 0, cancelAfterPages: 1 });

    expect(last).toMatchObject({ type: 'failed', name: 'AbortError' });
    expect(last.done).toBeLessThan(400);
  }, 120_000);
});
