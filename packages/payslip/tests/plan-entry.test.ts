import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as plan from '@odt/payslip/plan';
import { build } from 'esbuild';
import { describe, expect, it } from 'vitest';
import * as whole from '../src/index';

const PLAN = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../src/plan.ts');

describe('the entry a page can import, @odt/payslip/plan', () => {
  it('gives the same three functions as the main entry', () => {
    expect(Object.keys(plan).sort()).toEqual(['checkPasswords', 'pageNumbers', 'previewFileNames']);
    expect(plan.previewFileNames).toBe(whole.previewFileNames);
    expect(plan.checkPasswords).toBe(whole.checkPasswords);
    expect(plan.pageNumbers).toBe(whole.pageNumbers);
  });

  it('brings neither pdf.js nor pdf-lib into the page', async () => {
    const bundle = await build({
      entryPoints: [PLAN],
      bundle: true,
      format: 'esm',
      platform: 'browser',
      minify: true,
      write: false,
      metafile: true,
      logLevel: 'silent',
    });

    const sources = Object.keys(bundle.metafile.inputs);
    expect(sources.filter((source) => /pdfjs-dist|pdf-lib|pdf-text|split|analyse|build/.test(source))).toEqual([]);
    // The worker's script, which holds both libraries, is about 2.3 MB.
    expect(bundle.outputFiles[0].contents.length).toBeLessThan(60_000);
  });
});
