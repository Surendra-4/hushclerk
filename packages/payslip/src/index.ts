/**
 * @odt/payslip: split one payroll PDF into a file per employee, each locked with that employee's
 * own password. Nothing leaves the machine: the package makes no network request, and pdf.js,
 * which it loads to read the text, is given no address it could fetch from.
 *
 * ```ts
 * const analysis = await analysePayslips({ pdf, list }, { onProgress, signal });
 * // ...the visitor reviews analysis.pages and analysis.problems, and corrects assignments...
 * const naming = {
 *   list,
 *   assignment: analysis.pages.map((page) => page.employee),
 *   fileName: '{name}_{period}.pdf',
 *   period: analysis.period?.label ?? '',
 * };
 * const protection = { passwordColumn: 2, encryption: 'aes-256' as const };
 *
 * // Before building, from the list alone: the names the build will write (or what is wrong with
 * // the pattern), and whose payslip cannot be locked, with the reason for each.
 * const { fault, names, fields } = previewFileNames({ ...naming, protection });
 * const { missing, unusable, reasons } = checkPasswords(list, protection);
 *
 * const { zip, files, missingPassword, unusablePassword } = await buildPayslips({
 *   pdf,
 *   ...naming,
 *   // Written without a password on purpose. Anyone else who cannot be locked gets no file.
 *   protection: { ...protection, leaveUnlocked: missing },
 * });
 * ```
 *
 * `previewFileNames`, `checkPasswords` and `pageNumbers` need no PDF and are also exported from
 * `@odt/payslip/plan`, which loads neither pdf.js nor pdf-lib (7 kB against 2.2 MB): import them
 * from there on the page, and this entry only in the worker.
 *
 * Bundling. Run both functions in a Web Worker; an ordinary worker entry that imports this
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
 * between tasks. Given a signal, both functions give way to the event loop every 50 ms of work,
 * so a second call to the worker that aborts the signal takes effect within that time.
 */

export type {
  AnalyseRequest,
  AnalysisProblem,
  BuildRequest,
  BuildResult,
  EmployeeList,
  FileNameFault,
  FileNamePreview,
  FileNamesRequest,
  MatchReason,
  PageMatch,
  PasswordCheck,
  PasswordFault,
  PayPeriod,
  PayslipAnalysis,
  PayslipErrorCode,
  PayslipFile,
  ProblemKind,
  Protection,
  RunOptions,
} from './api';
export { analysePayslips } from './analyse';
export { buildPayslips } from './build';
export { pageNumbers } from './describe';
export { previewFileNames } from './file-names';
export { checkPasswords } from './passwords';
export { PayslipError } from './payslip-error';
