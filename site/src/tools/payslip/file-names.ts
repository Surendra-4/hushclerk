import type { EmployeeList } from '@odt/payslip/plan';

/**
 * The pattern a list starts with: by name, or by ID where the list has IDs and no names. What a
 * pattern means, and the name it gives each file, is the engine's to say (`previewFileNames`).
 */
export function defaultPattern({ nameColumn, idColumn }: Pick<EmployeeList, 'nameColumn' | 'idColumn'>): string {
  return nameColumn === undefined && idColumn !== undefined ? '{id}_{period}.pdf' : '{name}_{period}.pdf';
}
