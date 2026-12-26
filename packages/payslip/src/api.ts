/**
 * Public types of @odt/payslip: split one payroll PDF into a password-protected file per employee.
 *
 * The work is two calls with a person's check between them. `analysePayslips` reads the PDF and
 * says which employee each page belongs to; `buildPayslips` takes that assignment, corrected where
 * the person disagreed, and writes the files. Requests and results are plain data and Blobs, so
 * they survive postMessage. Pages and employees are zero-based indexes throughout: a page is its
 * position in the PDF, an employee is a row of `EmployeeList.rows`.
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
 * What a person has to look at before building. The pages of every kind down to 'surplus-payslips'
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
 *   employee and does not read like the payslips of two others or more ("Page 2 of 2").
 *   `employees` is the ID's owner.
 * - 'surplus-payslips': the pages would give the employee more payslips than others get. One of
 *   them is probably somebody else's; `pages` are all that the employee would have got.
 * - 'split-employee': the employee's pages are not next to each other.
 * - 'missing-employee': the employees have no page. Not said of those with 'surplus-payslips'.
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
  | 'surplus-payslips'
  | 'split-employee'
  | 'missing-employee';

export interface AnalysisProblem {
  kind: ProblemKind;
  /** One plain sentence a non-technical reader can act on. Page numbers in it start at 1. */
  message: string;
  /** The pages concerned, ascending. */
  pages: number[];
  /** With 'surplus-payslips': those of `pages` that are the first page of a payslip. The others go with them. */
  payslips?: number[];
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
  pdf: Blob;
  list: EmployeeList;
}

export interface PayslipAnalysis {
  /** One entry per page of the PDF, in page order. */
  pages: PageMatch[];
  problems: AnalysisProblem[];
  /** The pay period named on the first pages ("November 2026", "Nov-26", "11/2026"), when one is. */
  period: PayPeriod | null;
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
  pdf: Blob;
  list: EmployeeList;
  /**
   * The employee of every page, or null to leave the page out: `PageMatch.employee` of each
   * analysed page, with the visitor's corrections. An employee's pages go into one file in page order.
   */
  assignment: (number | null)[];
  /**
   * Name of each file, with fields in braces: `{name}_{period}.pdf`. `{period}` is `period` below,
   * `{name}` and `{id}` are the list's name and ID columns, and any column can be named by its
   * heading (`{Department}`), ignoring case. ".pdf" is added when missing. Namesakes are numbered
   * in list order (`_2`, `_3`), and what Windows or macOS refuse in a name is replaced;
   * `previewFileNames` gives the resulting names beforehand.
   */
  fileName: string;
  /** Text for the `{period}` field. */
  period: string;
  /** Lock each file with its employee's password. Omit to write the files unprotected. */
  protection?: Protection;
}

/** What `previewFileNames` is asked: a build request without its PDF. */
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
  /** Pages of the source PDF in the file, ascending. */
  pages: number[];
  /**
   * Whether the file opens only with the employee's password. False for every file when no
   * protection was asked for, and for the employees of `Protection.leaveUnlocked`.
   */
  protected: boolean;
}

export interface BuildResult {
  /**
   * One PDF per employee and `_summary.xlsx`, which lists every employee with file name, pages
   * and whether the file is protected. Passwords appear nowhere in it.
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
  /** Called as work advances: pages read while analysing, files written while building. */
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
 * - 'assignment-mismatch': the assignment does not fit this PDF and list (another file was analysed).
 */
export type PayslipErrorCode =
  | 'not-pdf'
  | 'damaged'
  | 'password-protected'
  | 'unsupported'
  | 'invalid-list'
  | 'invalid-template'
  | 'assignment-mismatch';
