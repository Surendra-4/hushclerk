import { passwordProblem, type PdfEncryption } from '@odt/pdf-protect';
import type { EmployeeList, PasswordCheck, PasswordFault, Protection } from './api';
import { cell, checkColumn, readRoster } from './roster';

/**
 * An employee's password: the cell of the password column without the white space around it.
 * The lock takes a password exactly as given, so a space left at the end of a cell would be part
 * of it. Spaces inside are kept.
 */
export function passwordOf(list: EmployeeList, employee: number, { passwordColumn }: Protection): string {
  return cell(list, employee, passwordColumn);
}

/** What keeps a password from locking a file, or undefined when it can. */
export function passwordFault(password: string, encryption: PdfEncryption): PasswordFault | undefined {
  return password === '' ? 'missing' : passwordProblem(password, encryption);
}

/**
 * Finds the employees whose payslip could not be locked, before anything is built: those with an
 * empty password cell, and those whose password cannot be used with the chosen encryption, each
 * with the reason. Every employee of the list is checked, with or without pages, and whether or
 * not `leaveUnlocked` names them. `buildPayslips` decides by the same rule.
 *
 * Throws PayslipError 'invalid-list' for a list without an ID or name column, or a password
 * column that is not a column number.
 */
export function checkPasswords(list: EmployeeList, protection: Protection): PasswordCheck {
  checkColumn(protection.passwordColumn, 'password');
  const check: PasswordCheck = { missing: [], unusable: [], reasons: {} };
  for (const employee of readRoster(list).employees) {
    const fault = passwordFault(passwordOf(list, employee, protection), protection.encryption);
    if (fault === undefined) continue;
    (fault === 'missing' ? check.missing : check.unusable).push(employee);
    check.reasons[employee] = fault;
  }
  return check;
}
