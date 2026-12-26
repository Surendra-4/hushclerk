import { PayslipError } from './payslip-error';

/**
 * The pages of every employee who has any, in list order. Throws 'assignment-mismatch' for a
 * page given to something that is not a row of the list.
 */
export function pagesByEmployee(assignment: readonly (number | null)[], rowCount: number): Map<number, number[]> {
  const pagesOf = new Map<number, number[]>();
  assignment.forEach((employee, page) => {
    if (employee === null) return;
    if (!Number.isInteger(employee) || employee < 0 || employee >= rowCount) {
      throw new PayslipError('assignment-mismatch', `A page is assigned to row ${String(employee)}, which this list does not have.`);
    }
    const pages = pagesOf.get(employee);
    if (pages === undefined) pagesOf.set(employee, [page]);
    else pages.push(page);
  });
  return new Map([...pagesOf].sort(([a], [b]) => a - b));
}
