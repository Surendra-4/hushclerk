/**
 * The part of @odt/payslip that works without a PDF: from the employee list, what a build would name
 * its files and whose payslip it could not lock; from what was read in the PDFs, which of them make up
 * the job and for which pay periods; and how a page is named. Unlike the package's main entry it loads
 * neither pdf.js nor pdf-lib, so a page can import it and ask on every keystroke; the heavy work stays
 * in the worker.
 */
export type {
  EmployeeList,
  FileNameFault,
  FileNamePreview,
  FileNamesRequest,
  JobFile,
  PasswordCheck,
  PasswordFault,
  PayPeriod,
  PdfReading,
  Protection,
} from './api';
export { listPages, namePages, placeOf } from './describe';
export type { PagePlace } from './describe';
export { previewFileNames } from './file-names';
export { arrangeFiles, payPeriods, uniqueNames } from './job';
export type { AddedFile, ArrangedFiles } from './job';
export { checkPasswords } from './passwords';
