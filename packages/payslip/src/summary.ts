import { writeXlsx } from '@odt/sheets';
import type { SheetColumn } from '@odt/sheets';
import type { EmployeeList, PasswordFault, PayslipFile } from './api';
import { pageNumbers } from './describe';
import type { Roster } from './roster';

/** Name of the summary inside the ZIP. The underscore sorts it ahead of the payslips. */
export const SUMMARY_NAME = '_summary.xlsx';

/** What became of an employee who has pages. */
export interface Outcome {
  pages: readonly number[];
  /** The file written for them; none when their payslip was left out. */
  file?: PayslipFile;
  /** What keeps their payslip from being locked, when the files are locked and something does. */
  fault?: PasswordFault;
  /** Whether the caller asked for this payslip to be written without a password. */
  onPurpose: boolean;
}

const WHY_NOT_LOCKED: Record<PasswordFault, string> = {
  missing: 'the list has no password for this employee',
  characters:
    'the password has characters other than unaccented letters, digits, punctuation and spaces, which PDF readers do not all read alike',
  'too-long': 'the password is longer than 127 characters',
};

function note({ file, fault, onPurpose }: Outcome): string {
  const why = fault === undefined ? '' : `: ${WHY_NOT_LOCKED[fault]}`;
  if (file === undefined) return `Not written${why}`;
  return onPurpose ? `Not locked, as chosen${why}` : '';
}

/**
 * The record of a build: every employee of the list with their file, its pages and whether it is
 * protected, and a note for those whose payslip was left out or left unlocked. It never holds a
 * password.
 */
export function writeSummary(
  list: EmployeeList,
  roster: Roster,
  outcomes: ReadonlyMap<number, Outcome>,
): Promise<Blob> {
  const identity = [
    ...(list.nameColumn === undefined ? [] : [{ header: 'Employee', values: roster.names }]),
    ...(list.idColumn === undefined ? [] : [{ header: 'ID', values: roster.ids }]),
  ];
  const headers = [...identity.map(({ header }) => header), 'File', 'Pages', 'Protected', 'Note'];
  const columns: SheetColumn[] = headers.map((header) => ({ header, type: 'text' }));

  const rows: string[][] = [];
  const listed = new Set([...roster.employees, ...outcomes.keys()]);
  for (const row of [...listed].sort((a, b) => a - b)) {
    const who = identity.map(({ values }) => values[row] ?? '');
    const outcome = outcomes.get(row);
    if (outcome === undefined) {
      rows.push([...who, '', '', '', 'No page was given to this employee']);
      continue;
    }
    const { file } = outcome;
    const locked = file === undefined ? '' : file.protected ? 'Yes' : 'No';
    rows.push([...who, file?.fileName ?? '', pageNumbers(outcome.pages), locked, note(outcome)]);
  }
  return writeXlsx([{ name: 'Payslips', columns, rows }]);
}
