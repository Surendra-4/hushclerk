/**
 * The part of @odt/payslip that works from the employee list alone: what a build would name its
 * files, whose payslip it could not lock, and how it writes page numbers. Unlike the package's
 * main entry it loads neither pdf.js nor pdf-lib, so a page can import it and ask on every
 * keystroke; the heavy work stays in the worker.
 */
export type {
  EmployeeList,
  FileNameFault,
  FileNamePreview,
  FileNamesRequest,
  PasswordCheck,
  PasswordFault,
  Protection,
} from './api';
export { pageNumbers } from './describe';
export { previewFileNames } from './file-names';
export { checkPasswords } from './passwords';
