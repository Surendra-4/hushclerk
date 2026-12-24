import type { ExportProgress, TableInfo } from '@odt/access';
import { formatCount } from '../../ui/format-count';
import { safeFileName, withoutExtension } from './file-names';

/** The most rows of one table that an export holds without a licence. */
export const FREE_ROWS_PER_TABLE = 1000;

/** Which tables to export: the one on screen, all of them, or the ones ticked in the list. */
export type ExportScope = 'current' | 'all' | 'chosen';

/** A workbook with a sheet per table, or CSV: one file for one table, a ZIP of files for several. */
export type ExportFormat = 'xlsx' | 'csv';

/** What the worker is asked to write: the engine's export options, as far as the screen sets them. */
export interface ExportRequest {
  /** Names of the tables, in the order they are written. */
  tables: string[];
  format: ExportFormat;
  /** The most rows to write of each table. Absent to write all of them. */
  rowLimit?: number;
}

/** An export as the visitor is told about it before it runs. */
export interface ExportPlan {
  request: ExportRequest;
  /** The name the download is saved under. */
  fileName: string;
  /** Rows the file will hold of each table, in the order of `request.tables`. */
  tableRows: number[];
  /** Rows the file will hold, over all its tables. */
  rows: number;
}

/** The tables an export covers, in the order the database lists them. */
export function tablesToExport(
  tables: readonly TableInfo[],
  scope: ExportScope,
  current: string | undefined,
  chosen: ReadonlySet<string>,
): TableInfo[] {
  if (scope === 'all') return [...tables];
  if (scope === 'current') return tables.filter((table) => table.name === current);
  return tables.filter((table) => chosen.has(table.name));
}

/** The tables that an export without a licence cuts short, largest first. */
export function tablesOverLimit(tables: readonly TableInfo[], limit: number = FREE_ROWS_PER_TABLE): TableInfo[] {
  return tables.filter((table) => table.rowCount > limit).sort((a, b) => b.rowCount - a.rowCount);
}

/** What the export of several tables as CSV comes out as: one file cannot hold them. */
function fileExtension(format: ExportFormat, tableCount: number): 'xlsx' | 'csv' | 'zip' {
  if (format === 'xlsx') return 'xlsx';
  return tableCount === 1 ? 'csv' : 'zip';
}

/**
 * The export of `tables` from the database in the file `databaseFile`. One table is saved under
 * its own name, several under the database's. With `rowLimit`, the first rows of each table only,
 * which the file's name then says.
 */
export function planExport(
  databaseFile: string,
  tables: readonly TableInfo[],
  format: ExportFormat,
  rowLimit?: number,
): ExportPlan {
  const single = tables.length === 1;
  const base = safeFileName(single ? tables[0].name : withoutExtension(databaseFile));
  const cut = rowLimit === undefined ? '' : ` (first ${formatCount(rowLimit)} rows${single ? '' : ' per table'})`;
  const request: ExportRequest = { tables: tables.map((table) => table.name), format };
  if (rowLimit !== undefined) request.rowLimit = rowLimit;
  const tableRows = tables.map((table) => Math.min(table.rowCount, rowLimit ?? table.rowCount));
  return {
    request,
    fileName: `${base}${cut}.${fileExtension(format, tables.length)}`,
    tableRows,
    rows: tableRows.reduce((sum, rows) => sum + rows, 0),
  };
}

/**
 * Rows written so far over all the tables of an export. The engine counts within the table it has
 * reached; the tables before that one are written in full.
 */
export function rowsWritten(plan: ExportPlan, progress: Pick<ExportProgress, 'tableIndex' | 'rows'>): number {
  const before = plan.tableRows.slice(0, progress.tableIndex).reduce((sum, rows) => sum + rows, 0);
  return before + progress.rows;
}

/** What the export button says: exactly what pressing it downloads. */
export function downloadLabel(plan: ExportPlan): string {
  const { tables, format } = plan.request;
  if (tables.length === 1) return `Download ${plan.fileName}`;
  return `Download ${formatCount(tables.length)} tables as ${format === 'xlsx' ? 'Excel' : 'CSV'}`;
}

/** What the button for an export cut at the free limit says. */
export function limitedDownloadLabel(tableCount: number, limit: number = FREE_ROWS_PER_TABLE): string {
  const rows = `Download the first ${formatCount(limit)} rows`;
  return tableCount === 1 ? rows : `${rows} of each table`;
}

/**
 * Why a licence is asked for, as facts: how many rows the tables over the limit have, and where
 * an export stops without one. `over` is what `tablesOverLimit` gave, and is not empty.
 */
export function limitFacts(over: readonly TableInfo[], limit: number = FREE_ROWS_PER_TABLE): string {
  const [largest, second] = over;
  const rows = (table: TableInfo): string => formatCount(table.rowCount);
  let sizes = `${largest.name} has ${rows(largest)} rows`;
  if (over.length === 2) sizes += ` and ${second.name} has ${rows(second)}`;
  if (over.length > 2) sizes += `, and ${formatCount(over.length - 1)} other tables have more than ${formatCount(limit)}`;
  return `${sizes}. Without a licence an export stops at ${formatCount(limit)} rows per table.`;
}
