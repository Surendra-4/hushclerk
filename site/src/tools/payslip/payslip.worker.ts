import { expose } from '@odt/app-kit';
import { analysePayslips, buildPayslips, readPayrollPdf } from '@odt/payslip';
import type { AnalyseRequest, BuildRequest, BuildResult, EmployeeList, PayslipAnalysis, PdfReading } from '@odt/payslip';
import { readSpreadsheet } from '@odt/sheets';
import { createPageImages } from './page-image';
import type { SplitOrder } from './plan';

type Progress = (done: number, total: number) => void;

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
  readPdf(pdf: Blob, onProgress: Progress): Promise<PdfReading> {
    return readPayrollPdf(pdf, { onProgress, signal: begin() });
  },

  readList: readSpreadsheet,

  /** Says which employee each page of the job belongs to. */
  analyse(files: AnalyseRequest['files'], list: EmployeeList, onProgress: Progress): Promise<PayslipAnalysis> {
    return analysePayslips({ files, list }, { onProgress, signal: begin() });
  },

  /** Writes the payslips into one ZIP. */
  build(files: BuildRequest['files'], order: SplitOrder, onProgress: Progress): Promise<BuildResult> {
    return buildPayslips({ files, ...order }, { onProgress, signal: begin() });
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
