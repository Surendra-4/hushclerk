import type { EmployeeList } from './api';
import { PayslipError } from './payslip-error';

/** The two columns that identify an employee, read out of the list. */
export interface Roster {
  /** ID of each row, trimmed; '' where the row or the list has none. */
  ids: string[];
  /** Name of each row, trimmed; '' where the row or the list has none. */
  names: string[];
  /** Rows that have an ID or a name: the employees. */
  employees: number[];
  /** What to call a row in a message: "Ramesh Kumar (EMP001)". */
  label(row: number): string;
}

/** The text of one cell; '' for a cell a ragged row does not have. */
export function cell(list: EmployeeList, row: number, column: number | undefined): string {
  return column === undefined ? '' : (list.rows[row]?.[column] ?? '').trim();
}

/** Throws 'invalid-list' unless `column` can index a row. */
export function checkColumn(column: number, what: string): void {
  if (!Number.isInteger(column) || column < 0) {
    throw new PayslipError('invalid-list', `The ${what} column must be a column number, not ${String(column)}.`);
  }
}

/** Reads the ID and name columns. Throws 'invalid-list' when the list names neither. */
export function readRoster(list: EmployeeList): Roster {
  const { idColumn, nameColumn } = list;
  if (idColumn === undefined && nameColumn === undefined) {
    throw new PayslipError('invalid-list', 'Say which column of the list holds the employee ID or the name.');
  }
  if (idColumn !== undefined) checkColumn(idColumn, 'ID');
  if (nameColumn !== undefined) checkColumn(nameColumn, 'name');

  const ids = list.rows.map((_, row) => cell(list, row, idColumn));
  const names = list.rows.map((_, row) => cell(list, row, nameColumn));
  return {
    ids,
    names,
    employees: ids.flatMap((id, row) => (id !== '' || names[row] !== '' ? [row] : [])),
    label(row) {
      const id = ids[row];
      const name = names[row];
      if (name && id) return `${name} (${id})`;
      return name || id || `row ${row + 1}`;
    },
  };
}
