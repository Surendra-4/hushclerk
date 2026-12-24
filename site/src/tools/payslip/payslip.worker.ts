import { expose } from '@odt/app-kit';
import { analysePayslips, buildPayslips } from '@odt/payslip';
import type { BuildResult, EmployeeList, PayPeriod, PayslipAnalysis } from '@odt/payslip';
import { readSpreadsheet } from '@odt/sheets';
import { createPageImages } from './page-image';
import type { SplitOrder } from './plan';

type Progress = (done: number, total: number) => void;

/** What a first reading of the payroll PDF finds, before there is a list to match it against. */
export interface PdfFacts {
  pageCount: number;
  /** Pages with no text at all, as scanned pages are. */
  textless: number[];
  /** The pay period the first pages name, if they name one. */
  period: PayPeriod | null;
}

/** A list of nobody: analysing against it reads every page and matches none. */
const NOBODY: EmployeeList = { headers: [], rows: [], idColumn: 0 };

const pageImages = createPageImages();
let running: AbortController | undefined;

/** Starts a long call in place of whatever was running, and returns the signal that `cancel` aborts. */
function begin(): AbortSignal {
  running?.abort();
  running = new AbortController();
  return running.signal;
}

const api = {
  /** Reads every page of a PDF. Rejects as the engine does for a file it cannot use. */
  async inspect(pdf: Blob, onProgress: Progress): Promise<PdfFacts> {
    const { pages, problems, period } = await analysePayslips({ pdf, list: NOBODY }, { onProgress, signal: begin() });
    return {
      pageCount: pages.length,
      textless: problems.find((problem) => problem.kind === 'no-text')?.pages ?? [],
      period,
    };
  },

  readList: readSpreadsheet,

  /** Says which employee each page belongs to. */
  analyse(pdf: Blob, list: EmployeeList, onProgress: Progress): Promise<PayslipAnalysis> {
    return analysePayslips({ pdf, list }, { onProgress, signal: begin() });
  },

  /** Writes the payslips into one ZIP. */
  build(pdf: Blob, order: SplitOrder, onProgress: Progress): Promise<BuildResult> {
    return buildPayslips({ pdf, ...order }, { onProgress, signal: begin() });
  },

  /** Stops the long call that is running. It rejects with an AbortError. */
  cancel(): void {
    running?.abort();
  },

  /** One page of a PDF as a PNG `width` pixels wide. `id` tells one PDF from another. */
  pageImage: pageImages.draw,

  /** Lets go of the PDF kept open for its pages. */
  closePdf: pageImages.close,
};

export type PayslipApi = typeof api;

expose(api);
