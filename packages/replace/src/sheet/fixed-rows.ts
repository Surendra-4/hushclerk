import { createNsScanner } from '@odt/xml';
import { canonicalNs, NS_SPREADSHEET } from '../core/namespaces';
import { parseRange, type CellRange } from './cell-ref';
import { decodeXstring } from './xstring';

/** Why the text of a cell is fixed: something else in the workbook repeats it or finds it by name. */
export type FixedRole = 'header' | 'total' | 'field';

/** Why text with such a role is reported and not replaced; each completes "… was left unchanged:". */
export const FIXED_REASONS: Readonly<Record<FixedRole, string>> = {
  header: 'it is a table column header, and formulas and the table definition refer to it by name',
  total: 'it is a label in a table totals row, which the table definition repeats',
  field: 'it names a PivotTable field, and the PivotTable finds its data under that name',
};

/** Rows of a sheet whose cells are fixed. */
export interface FixedRows extends CellRange {
  role: FixedRole;
}

/**
 * The header row and the totals row of a table part. Excel keeps every column name both in its
 * header cell and in the table part (tableColumn/@name), and repairs a workbook where the two
 * differ; the labels of a totals row are kept twice in the same way (@totalsRowLabel).
 */
export function readTableRows(src: string): FixedRows[] {
  const scanner = createNsScanner(src);
  while (scanner.next()) {
    if (scanner.kind !== 'open' && scanner.kind !== 'empty') continue;
    if (scanner.local !== 'table' || canonicalNs(scanner.ns) !== NS_SPREADSHEET) break;
    const range = parseRange(scanner.attr('ref') ?? '');
    if (range === undefined) break;
    const rows: FixedRows[] = [];
    const headers = rowCount(scanner.attr('headerRowCount'), 1);
    const totals = rowCount(scanner.attr('totalsRowCount'), 0);
    if (headers > 0) rows.push({ ...range, bottom: range.top + headers - 1, role: 'header' });
    if (totals > 0) rows.push({ ...range, top: range.bottom - totals + 1, role: 'total' });
    return rows;
  }
  return [];
}

/**
 * The heading row of the cells a PivotTable is built from, read from its cache definition. The
 * cache knows each column by its heading (cacheField/@name); once a heading changes, a refresh no
 * longer finds the column and drops the field from the PivotTable.
 *
 * Undefined when the source is not a range of a sheet in this workbook: a table has its own
 * header row, and a named range or another workbook is not followed.
 */
export function readPivotSource(src: string): { sheet: string; rows: FixedRows } | undefined {
  const scanner = createNsScanner(src);
  while (scanner.next()) {
    if (scanner.kind !== 'open' && scanner.kind !== 'empty') continue;
    if (canonicalNs(scanner.ns) !== NS_SPREADSHEET) continue;
    if (scanner.depth === 1 && scanner.local !== 'pivotCacheDefinition') break;
    if (scanner.depth !== 3 || scanner.local !== 'worksheetSource') continue;
    const sheet = scanner.attr('sheet');
    const range = parseRange(scanner.attr('ref') ?? '');
    if (sheet === undefined || range === undefined) break;
    return { sheet: decodeXstring(sheet), rows: { ...range, bottom: range.top, role: 'field' } };
  }
  return undefined;
}

/** Why the cell at a row and column is fixed, if it is. */
export function fixedRoleAt(rows: readonly FixedRows[], row: number, column: number): FixedRole | undefined {
  for (const range of rows) {
    if (row >= range.top && row <= range.bottom && column >= range.left && column <= range.right) {
      return range.role;
    }
  }
  return undefined;
}

function rowCount(value: string | undefined, fallback: number): number {
  const count = value === undefined ? fallback : Number(value);
  return Number.isInteger(count) && count >= 0 ? count : fallback;
}
