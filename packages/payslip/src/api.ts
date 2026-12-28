/**
 * Public types of @odt/payslip: split payroll PDFs into a password-protected file per employee.
 *
 * A job is one PDF or several, with one employee list. `readPayrollPdf` reads each PDF by itself, so
 * that one that cannot be used stops no other. `analysePayslips` then says which employee every page
 * of the job belongs to, and `buildPayslips` takes that assignment, corrected where a person
 * disagreed, and writes the files. Requests and results are plain data and Blobs, so they survive
 * postMessage. Pages and employees are zero-based indexes throughout: a page is its position in the
 * job, whose files follow each other in the order given (`placeOf` says which file that is), and an
 * employee is a row of `EmployeeList.rows`.
 */
import type { PasswordProblem, PdfEncryption } from '@odt/pdf-protect';

/** The employee list, as read from the visitor's spreadsheet with the header row taken off. */
export interface EmployeeList {
  /** Column headings. A file-name template refers to a column by its heading. */
  headers: string[];
  /** One row per employee, cells as text. Rows may be ragged; a row with neither ID nor name is ignored. */
  rows: string[][];
  /** Column holding the employee ID, when the list has one. At least one of the two columns is needed. */
  idColumn?: number;
  /** Column holding the employee's name, when the list has one. */
  nameColumn?: number;
}

/** What reading one PDF found: all that finding its payslips asks of it. Plain data. */
export interface PdfReading {
  /** SHA-256 of the file. A build refuses a file that is not the one that was read, by this. */
  digest: string;
  /** The text of every page, in page order. Blank for a page that has none, as a scanned page has. */
  texts: string[];
  /** The pay periods its first pages name ("November 2026", "Nov-26", "11/2026"), the likeliest first. */
  periods: PayPeriod[];
}

/** A PDF of a job, as far as saying where a page is goes. */
export interface JobFile {
  /** Its file name, with the folders above it in front where they are needed to tell two files apart. */
  name: string;
  pageCount: number;
}

/**
 * A PDF that was analysed. Whose a page is was found in this file at this place of the job, so a build is
 * given both back and refuses any other file, and any other order.
 */
export interface AnalysedFile extends JobFile {
  /** The page of the job that is the file's first. */
  firstPage: number;
  /** `PdfReading.digest`. */
  digest: string;
}

/**
 * How a page was matched to its employee.
 * - 'id-and-name': the employee's ID is on the page and the name confirms it.
 * - 'id': the ID is on the page; the name is not on the list or was not found on the page. For an ID
 *   of digits only that is not always enough: see 'unconfirmed-number'.
 * - 'name': only the name was found. That is not always enough: see 'unconfirmed-name'.
 * - 'continuation': the page has text that identifies no one, and it follows that employee's page.
 */
export type MatchReason = 'id-and-name' | 'id' | 'name' | 'continuation';

export interface PageMatch {
  /** The employee the page belongs to; null when it is left unassigned. */
  employee: number | null;
  /** Null exactly when `employee` is null. */
  reason: MatchReason | null;
}

/**
 * What a person has to look at before building. The pages of every kind down to 'other-kind-of-file'
 * are left unassigned.
 * - 'no-text': the pages hold no text at all, as scanned pages do. Scans cannot be read here (there
 *   is no text recognition), and such a page may as well be the next person's as the one's before it.
 * - 'unmatched-page': the pages match no one: a cover or summary sheet.
 * - 'unlisted-payslip': the pages match no one but read like the payslips around them, so they
 *   probably belong to someone missing from the list.
 * - 'ambiguous-page': the page matches several employees, or names three or more, as a summary does.
 *   A number in a date counts here, against an ID that no name confirms.
 * - 'id-name-conflict': the page carries one employee's ID and another's name; `employees` is
 *   [the ID's owner, then whose names were found].
 * - 'unconfirmed-number': the page carries an employee's ID that is digits only and not the name,
 *   and the other payslips have both, or there is no other payslip to compare it with. Any number
 *   on a page can be such an ID ("Present 26 Days"). `employees` is the ID's owner.
 * - 'unconfirmed-name': the page carries an employee's name and not the ID, while the other payslips
 *   have both. The name may be part of a longer one ("Ramesh Kumar" of "Ramesh Kumar Singh").
 *   `employees` is the one whose name it is.
 * - 'stray-number': the page carries an employee's ID that is digits only, follows no page of that
 *   employee and does not read like the payslips of others ("Page 2 of 2"), or is in a job of several
 *   files without another payslip to compare it with. `employees` is the ID's owner.
 * - 'other-file-name': the page matches an employee, and its file is named after somebody else: "Ramesh
 *   Kumar Singh.pdf" for Ramesh Kumar, whose ID is not on the page. `employees` is the one it matches.
 * - 'surplus-payslips': the pages would give the employee more payslips than others get, or are out of
 *   several files. One of them is probably somebody else's, or of another month; `pages` are all that
 *   the employee would have got.
 * - 'other-kind-of-file': the pages go to the employee only while a file that does not read like the payslips
 *   is counted among them: a letter beside a payroll that names somebody on the list. `pages` are the ones
 *   that the employee gets with that file and not without it; `employees` is that employee.
 * - 'split-employee': the employee's pages are not next to each other in their file.
 * - 'missing-employee': the employees have no page. Not said of those with 'surplus-payslips' or
 *   'other-kind-of-file'.
 */
export type ProblemKind =
  | 'no-text'
  | 'unmatched-page'
  | 'unlisted-payslip'
  | 'ambiguous-page'
  | 'id-name-conflict'
  | 'unconfirmed-number'
  | 'unconfirmed-name'
  | 'stray-number'
  | 'other-file-name'
  | 'surplus-payslips'
  | 'other-kind-of-file'
  | 'split-employee'
  | 'missing-employee';

export interface AnalysisProblem {
  kind: ProblemKind;
  /**
   * One plain sentence a non-technical reader can act on. A page in it is a number that starts at 1, and
   * in a job of several files goes with the name of its file.
   */
  message: string;
  /** The pages concerned, ascending. */
  pages: number[];
  /**
   * With 'surplus-payslips': the pages that may each be another payslip. The others of `pages` go with
   * them. One that was left out before, for a doubt of its own, is among these and not among `pages`.
   */
  payslips?: number[];
  /** With 'other-file-name': the employees whose listed name the file has. None where it is somebody not on the list. */
  namedAfter?: number[];
  /** With 'other-kind-of-file': the files that do not read like the payslips, as positions in the files of the job. */
  otherFiles?: number[];
  /** The employees concerned. */
  employees: number[];
}

export interface PayPeriod {
  year: number;
  /** 1 for January. */
  month: number;
  /** Ready for a file name: "Nov2026". */
  label: string;
}

export interface AnalyseRequest {
  /** The files of the job with what was read in each, in the order `arrangeFiles` puts them. */
  files: { name: string; reading: PdfReading }[];
  list: EmployeeList;
}

export interface PayslipAnalysis {
  /** The files of the request: what `placeOf` tells a page's place by, and what a build is given back. */
  files: AnalysedFile[];
  /** One entry per page of the job: the pages of the first file, then those of the next. */
  pages: PageMatch[];
  problems: AnalysisProblem[];
  /**
   * The files that do not read like the payslips, as positions in `files`, ascending: a letter beside the
   * payslips, or a payslip of another employer. Their pages may well be given to someone. Empty when there
   * are none, and where all would be such files, since then nothing tells them apart.
   */
  otherKindFiles: number[];
}

export interface Protection {
  /**
   * Column of the list holding each employee's password. A cell is used without the white space
   * around it: the lock takes a password exactly as given, and a space left at the end of a
   * spreadsheet cell would become part of it, unseen by whoever then cannot open the file.
   * Spaces inside the password are kept.
   *
   * A password can be used when every PDF reader turns it into the same bytes: the letters,
   * digits, punctuation and space of ASCII (U+0020 to U+007E), and under 'aes-256' at most 127
   * characters. Under 'aes-128' only the first 32 characters count.
   */
  passwordColumn: number;
  encryption: PdfEncryption;
  /**
   * Employees whose payslips are written without a password on purpose: the visitor's answer for
   * those whose password is missing or cannot be used. Whoever is named here gets an unlocked
   * file, whatever their password cell holds. Everyone else is locked, or left out and reported
   * when their password is missing or cannot be used.
   */
  leaveUnlocked?: number[];
}

/**
 * Why a payslip cannot be locked with the password the list has for it.
 * - 'missing': the cell is empty.
 * - 'characters': the password has a character outside those every PDF reader reads alike.
 * - 'too-long': it is longer than the 127 characters 'aes-256' takes.
 */
export type PasswordFault = 'missing' | PasswordProblem;

/** The employees of a list whose payslips could not be locked, and why. */
export interface PasswordCheck {
  /** Employees whose password cell is empty. */
  missing: number[];
  /** Employees whose password cannot be used: see `Protection.passwordColumn`. */
  unusable: number[];
  /** The reason for every employee of the two lists, by employee. */
  reasons: Record<number, PasswordFault>;
}

export interface BuildRequest {
  /** `PayslipAnalysis.files`, each with its PDF. Each is opened when its first page is wanted. */
  files: (AnalysedFile & { pdf: Blob })[];
  list: EmployeeList;
  /**
   * The employee of every page, or null to leave the page out: `PageMatch.employee` of each
   * analysed page, with the visitor's corrections. An employee's pages go into one file in the order
   * of the job, whichever files they come from.
   */
  assignment: (number | null)[];
  /**
   * Name of each file, with fields in braces: `{name}_{period}.pdf`. `{period}` is `period` below,
   * `{name}` and `{id}` are the list's name and ID columns, and any column can be named by its
   * heading (`{Department}`), ignoring case. ".pdf" is added when missing. Namesakes are numbered
   * in list order (`_2`, `_3`), and what Windows or macOS refuse in a name is replaced. A field that
   * is empty in every file, as `{period}` is without one, is left out with a separator beside it, and
   * with it a pair of round or square brackets that held nothing else;
   * `previewFileNames` gives the resulting names beforehand.
   */
  fileName: string;
  /** Text for the `{period}` field. */
  period: string;
  /** Lock each file with its employee's password. Omit to write the files unprotected. */
  protection?: Protection;
}

/** What `previewFileNames` is asked: a build request without its PDFs. */
export interface FileNamesRequest {
  list: EmployeeList;
  /** The pattern, as `BuildRequest.fileName`. */
  fileName: string;
  period: string;
  /** As in `BuildRequest`. Left out, every employee of the list is named, as if each had a page. */
  assignment?: (number | null)[];
  /** As in `BuildRequest`. With it, the pattern must not use the password column. */
  protection?: Protection;
}

/**
 * What is wrong with a file-name pattern. `message` is the sentence `buildPayslips` rejects the
 * same pattern with, as 'invalid-template'.
 * - 'unclosed': a "{" has no "}" after it.
 * - 'unknown-field': what stands between a pair of braces is no column of the list. `field` is
 *   that text as written, '' for empty braces.
 * - 'password-field': the field is the password column of files that are to be locked.
 */
export type FileNameFault =
  | { kind: 'unclosed'; message: string }
  | { kind: 'unknown-field' | 'password-field'; field: string; message: string };

export interface FileNamePreview {
  /** What is wrong with the pattern; null when it can be used. */
  fault: FileNameFault | null;
  /**
   * The file name of every employee who has pages, in list order: exactly the names
   * `buildPayslips` writes. Empty while the pattern is at fault.
   */
  names: { employee: number; fileName: string }[];
  /**
   * The fields the pattern can use with this list, without their braces: name, id and period,
   * then every other column by its heading. The password column is left out, and so is a heading
   * no field can reach: an empty one, one with a brace in it, a second one of the same wording.
   */
  fields: string[];
}

export interface PayslipFile {
  employee: number;
  /** Name of the file inside the ZIP: safe on Windows and macOS, and unique. */
  fileName: string;
  /** Pages of the job in the file, ascending. */
  pages: number[];
  /**
   * Whether the file opens only with the employee's password. False for every file when no
   * protection was asked for, and for the employees of `Protection.leaveUnlocked`.
   */
  protected: boolean;
}

export interface BuildResult {
  /**
   * One PDF per employee and `_summary.xlsx`, which lists every employee with file name, the pages
   * it was made of, and in a job of several files which file they are from, and whether the file is
   * protected. Passwords appear nowhere in it.
   */
  zip: Blob;
  /** The files written, in list order, each saying whether it is locked. */
  files: PayslipFile[];
  /**
   * Employees who have pages but an empty password cell, and are not in
   * `Protection.leaveUnlocked`. Their files were not written: with protection asked for, nobody's
   * payslip goes out unprotected unless the caller named them.
   */
  missingPassword: number[];
  /**
   * Employees who have pages but a password that cannot be used (see `Protection.passwordColumn`),
   * and are not in `Protection.leaveUnlocked`. Their files were not written either; everyone
   * else's were.
   */
  unusablePassword: number[];
  /**
   * The source pages carried links, comments or form fields. Only what is printed on a page is
   * copied, so those were dropped.
   */
  annotationsDropped: boolean;
}

export interface RunOptions {
  /** Called as work advances: with the pages of the PDF read, the pages of the job matched, which may come round a second time, or the files written. */
  onProgress?(done: number, total: number): void;
  /** Aborting rejects the call with the signal's reason. */
  signal?: AbortSignal;
}

/**
 * - 'not-pdf': the file is not a PDF.
 * - 'damaged': the PDF cannot be read reliably.
 * - 'password-protected': the PDF is encrypted, whether or not it asks for a password to open.
 * - 'unsupported': a page cannot be cut out without taking parts of other pages with it.
 * - 'invalid-list': no ID or name column, or a column that is not a column index.
 * - 'invalid-template': the file-name template has an unknown or unclosed field, or would put
 *   the password into the file name.
 * - 'assignment-mismatch': the assignment does not fit these PDFs and this list: others were analysed, or
 *   these in another order.
 * - 'changed-file': PDFs of the job are not the ones that were read, or can be read no more. All of them
 *   are named at once.
 * - 'not-split': the pages of a PDF could not be copied, for a reason that was not foreseen.
 */
export type PayslipErrorCode =
  | 'not-pdf'
  | 'damaged'
  | 'password-protected'
  | 'unsupported'
  | 'invalid-list'
  | 'invalid-template'
  | 'assignment-mismatch'
  | 'changed-file'
  | 'not-split';
