import type { EmployeeList, PasswordFault, Protection } from '@odt/payslip/plan';

export type Encryption = Protection['encryption'];

/** The engine's reason why a password that is there still cannot lock a file. */
export type PasswordProblem = Exclude<PasswordFault, 'missing'>;

/** The ways a date of the list can be written into a password, the commonest first. */
export const DATE_FORMS = ['DDMMYYYY', 'DD-MM-YYYY', 'DD/MM/YYYY', 'YYYY-MM-DD'] as const;
export type DateForm = (typeof DATE_FORMS)[number];

/**
 * A date as the spreadsheet reader hands it over. Whatever the sheet shows ("14-May-90",
 * "14/05/1990"), a date cell arrives as 1990-05-14, with its time of day after a space when it has
 * one. An employee is told their password in some other form, so a date is written out again.
 */
const READ_DATE = /^(\d{4})-(\d{2})-(\d{2})(?: \d{2}:\d{2}:\d{2})?$/;
/** Shorter than this, the first two characters would give too much of a password away. */
const MASKED_FROM = 6;

const cell = (list: EmployeeList, row: number, column: number): string => (list.rows[row]?.[column] ?? '').trim();

/** Whether a cell holds a date, as opposed to text someone typed. */
export function isDate(cellText: string): boolean {
  return READ_DATE.test(cellText.trim());
}

/** The password a cell stands for: a date written in `form`, anything else as it is. */
export function passwordOf(cellText: string, form: DateForm): string {
  const text = cellText.trim();
  const date = READ_DATE.exec(text);
  if (date === null) return text;
  const [, year, month, day] = date;
  switch (form) {
    case 'DDMMYYYY':
      return `${day}${month}${year}`;
    case 'DD-MM-YYYY':
      return `${day}-${month}-${year}`;
    case 'DD/MM/YYYY':
      return `${day}/${month}/${year}`;
    case 'YYYY-MM-DD':
      return `${year}-${month}-${day}`;
  }
}

/**
 * A password as it may be shown on screen: its length, and its first two characters when it is
 * long enough for those to say little. Enough to see that the right column was chosen and how a
 * date is written, never the password itself.
 */
export function maskPassword(password: string): string {
  const characters = [...password];
  const shown = characters.length < MASKED_FROM ? 0 : 2;
  return characters.slice(0, shown).join('') + '•'.repeat(characters.length - shown);
}

/** The first of `employees` whose password is a date, or undefined when the column holds none. */
export function firstDated(list: EmployeeList, passwordColumn: number, employees: readonly number[]): number | undefined {
  return employees.find((row) => isDate(cell(list, row, passwordColumn)));
}

/**
 * The list as the engine is to read it when it locks the files: the password column holds each
 * password the way its employee will type it. Rows too short to reach the column stay as they are,
 * which the engine reads as no password.
 */
export function withPasswords(list: EmployeeList, passwordColumn: number, form: DateForm): EmployeeList {
  const rows = list.rows.map((row) => {
    const written = row[passwordColumn];
    if (written === undefined || !isDate(written)) return row;
    const changed = [...row];
    changed[passwordColumn] = passwordOf(written, form);
    return changed;
  });
  return { ...list, rows };
}
