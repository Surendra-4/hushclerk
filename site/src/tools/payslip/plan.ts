/**
 * What "Split and download" would do with everything as it stands: the request for the engine, the
 * name each file will get, and what still stands in the way.
 *
 * The names and the verdict on each password are the engine's own, asked of the same request that
 * is then built, so what the visitor is shown is what the build writes.
 */
import type { BuildRequest } from '@odt/payslip';
import { checkPasswords, previewFileNames } from '@odt/payslip/plan';
import type { EmployeeList, FileNamePreview, Protection } from '@odt/payslip/plan';
import { withPasswords } from './passwords';
import type { DateForm, Encryption } from './passwords';
import type { Review } from './review';

/** How the files are to be locked. */
export interface Locking {
  /** The column of the list that holds the passwords, once one is chosen. */
  column: number | undefined;
  /** How a date in that column is written into a password. */
  dateForm: DateForm;
  encryption: Encryption;
  /**
   * The employees whose payslips the visitor chose to write unlocked, because they cannot be
   * locked: no password in the list, or one that cannot be used. The choice covers the people it
   * was made for and no one who turns up in the same state later.
   */
  leaveUnlocked: readonly number[];
}

export interface SplitSettings {
  /** The employee list, with its name or ID column chosen. */
  list: EmployeeList;
  review: Review;
  pattern: string;
  period: string;
  /** Null when the files are not locked: the visitor did not ask for it, or has no licence. */
  locking: Locking | null;
}

/** What the worker needs for a build: the engine's request, apart from the PDFs themselves. */
export type SplitOrder = Omit<BuildRequest, 'files'>;

/**
 * Why nothing can be written yet.
 * - 'undecided-pages': pages belong to no one and the visitor has not said what to do with them.
 * - 'no-payslips': no employee has a page.
 * - 'file-name': the pattern is one the engine refuses.
 * - 'password-column': the files are to be locked and no column holds the passwords.
 * - 'missing-passwords': employees have no password, and the visitor has not chosen to leave their payslips unlocked.
 * - 'unusable-passwords': employees have a password that cannot be used, and the same choice is open.
 */
export type Blocker =
  | 'undecided-pages'
  | 'no-payslips'
  | 'file-name'
  | 'password-column'
  | 'missing-passwords'
  | 'unusable-passwords';

export interface SplitPlan {
  /** Empty when everything is settled. */
  blockers: Blocker[];
  /** The engine's reading of the pattern: its fault, if any, and the file of every employee who has pages. */
  naming: FileNamePreview;
  /** Employees who have pages and no password, when the files are to be locked. */
  withoutPassword: number[];
  /** Employees who have pages and a password that cannot be used. */
  unusablePassword: number[];
  /** Employees whose files are locked, in list order. */
  locked: number[];
  /** Null while something blocks. */
  order: SplitOrder | null;
}

/**
 * The list as the engine is to read it, and the lock it is to put on the files. With the files
 * locked, each password stands in the list the way its employee will type it. There is no lock
 * when the files are not locked, or while no column holds the passwords.
 */
export function listAndLock(list: EmployeeList, locking: Locking | null): { list: EmployeeList; protection?: Protection } {
  if (locking === null || locking.column === undefined) return { list };
  return {
    list: withPasswords(list, locking.column, locking.dateForm),
    protection: { passwordColumn: locking.column, encryption: locking.encryption },
  };
}

/** Works out what a build would do and what blocks it. Only employees who have pages can block. */
export function planSplit({ list, review, pattern, period, locking }: SplitSettings): SplitPlan {
  const { payslips } = review;
  const hasPages = new Set(payslips);
  const agreed = new Set(locking?.leaveUnlocked);

  const { list: written, protection: lock } = listAndLock(list, locking);
  const check = lock === undefined ? undefined : checkPasswords(written, lock);
  const withoutPassword = check?.missing.filter((employee) => hasPages.has(employee)) ?? [];
  const unusablePassword = check?.unusable.filter((employee) => hasPages.has(employee)) ?? [];
  const cannotLock = new Set([...withoutPassword, ...unusablePassword]);
  const leaveUnlocked = payslips.filter((employee) => cannotLock.has(employee) && agreed.has(employee));

  const order: SplitOrder = {
    list: written,
    assignment: review.assignment,
    fileName: pattern,
    period,
    protection: lock === undefined ? undefined : { ...lock, leaveUnlocked },
  };
  const naming = previewFileNames(order);

  const blockers: Blocker[] = [];
  if (review.undecided.length > 0) blockers.push('undecided-pages');
  if (payslips.length === 0) blockers.push('no-payslips');
  if (naming.fault !== null) blockers.push('file-name');
  if (locking !== null && locking.column === undefined) blockers.push('password-column');
  if (withoutPassword.some((employee) => !agreed.has(employee))) blockers.push('missing-passwords');
  if (unusablePassword.some((employee) => !agreed.has(employee))) blockers.push('unusable-passwords');

  return {
    blockers,
    naming,
    withoutPassword,
    unusablePassword,
    locked: lock === undefined ? [] : payslips.filter((employee) => !cannotLock.has(employee)),
    order: blockers.length > 0 ? null : order,
  };
}
