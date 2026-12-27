/**
 * @odt/payslip: split payroll PDFs into a file per employee, each locked with that employee's own
 * password. Nothing leaves the machine: the package makes no network request, and pdf.js, which it
 * loads to read the text, is given no address it could fetch from.
 *
 * ```ts
 * // A job is one PDF or several. Each is read by itself: one that is damaged, locked or no PDF at all
 * // rejects its own call with a PayslipError, and the job goes on with the others.
 * const reading = await readPayrollPdf(pdf, { onProgress, signal });
 *
 * // The files in the order of the job, a copy left out; and the months they are for, which should be one.
 * const { files, copies } = arrangeFiles(read); // read: { path, size, reading, ... }[]
 * const [{ period }] = payPeriods(files.map(({ file }) => file.reading));
 *
 * const analysis = await analysePayslips({ files: files.map(({ name, file }) => ({ name, reading: file.reading })), list });
 * // ...the visitor reviews analysis.pages and analysis.problems, and corrects assignments...
 * const naming = {
 *   list,
 *   assignment: analysis.pages.map((page) => page.employee),
 *   fileName: '{name}_{period}.pdf',
 *   period: period.label,
 * };
 * const protection = { passwordColumn: 2, encryption: 'aes-256' as const };
 *
 * // Before building, from the list alone: the names the build will write (or what is wrong with
 * // the pattern), and whose payslip cannot be locked, with the reason for each.
 * const { fault, names, fields } = previewFileNames({ ...naming, protection });
 * const { missing, unusable, reasons } = checkPasswords(list, protection);
 *
 * const { zip, files: written, missingPassword, unusablePassword } = await buildPayslips({
 *   files: analysis.files.map((file, index) => ({ ...file, pdf: files[index].file.pdf })),
 *   ...naming,
 *   // Written without a password on purpose. Anyone else who cannot be locked gets no file.
 *   protection: { ...protection, leaveUnlocked: missing },
 * });
 * ```
 *
 * A page is its position in the job throughout, the first file's pages before the next one's.
 * `placeOf` says which file that is and which page of it, and `listPages` and `namePages` put pages
 * into words. These, `arrangeFiles`, `payPeriods`, `previewFileNames` and `checkPasswords` need no PDF
 * and are also exported from `@odt/payslip/plan`, which loads neither pdf.js nor pdf-lib (7 kB against
 * 2.2 MB): import them from there on the page, and this entry only in the worker.
 *
 * Bundling. Run the three calls that take a PDF or its text in a Web Worker; an ordinary worker entry that imports this
 * package is all the site needs (checked in Chromium with esbuild and with Vite, classic and
 * module workers). The text is read with pdf.js (pdfjs-dist), which this package imports whole,
 * parser included, and runs in the calling thread: pdf.js starts no worker of its own and is given
 * no URL to fetch fonts, character maps or decoders from. So there is no `workerSrc` to set, no
 * pdfjs-dist file to copy next to the site, and `GlobalWorkerOptions` must be left alone.
 * - Keep pdfjs-dist in the same chunk as this package. src/pdf-text.ts imports
 *   hide-post-message, pdf.worker.mjs and restore-post-message in that order, which stops pdf.js
 *   from announcing itself to the page; split off into a vendor chunk of its own, pdf.js would be
 *   evaluated first and the page would receive one stray message
 *   (`{ sourceName: 'worker', targetName: 'main', action: 'ready' }`) ahead of every reply.
 * - The worker script comes to about 2.3 MB minified, 0.8 MB compressed, of which pdf.js is
 *   1.8 MB. The site starts the worker with the page all the same: a visitor who goes offline to
 *   check that nothing is uploaded must find the tool already loaded.
 *
 * Cancelling. Inside a worker an abort can only arrive as a message, and messages are delivered
 * between tasks. Given a signal, all three give way to the event loop every 50 ms of work,
 * so a second call to the worker that aborts the signal takes effect within that time.
 */

export type {
  AnalysedFile,
  AnalyseRequest,
  AnalysisProblem,
  BuildRequest,
  BuildResult,
  EmployeeList,
  FileNameFault,
  FileNamePreview,
  FileNamesRequest,
  JobFile,
  MatchReason,
  PageMatch,
  PasswordCheck,
  PasswordFault,
  PayPeriod,
  PayslipAnalysis,
  PayslipErrorCode,
  PayslipFile,
  PdfReading,
  ProblemKind,
  Protection,
  RunOptions,
} from './api';
export { analysePayslips } from './analyse';
export { buildPayslips } from './build';
export { listPages, namePages, placeOf } from './describe';
export type { PagePlace } from './describe';
export { previewFileNames } from './file-names';
export { arrangeFiles, payPeriods, uniqueNames } from './job';
export type { AddedFile, ArrangedFiles } from './job';
export { checkPasswords } from './passwords';
export { PayslipError } from './payslip-error';
export { readPayrollPdf } from './read';
