import type { DatabaseInfo, ExportProgress, ExportedFile, TableInfo } from '@odt/access';
import { counted, formatCount } from '../../ui/format-count';
import type { Sample } from '../../ui/sample';
import { rowsWritten } from './export-plan';
import type { ExportFormat, ExportPlan } from './export-plan';

/** For a visitor without a database at hand. */
export const SAMPLE: Sample = { label: 'Try a sample database', files: ['Sample database.mdb'] };

const list = new Intl.ListFormat('en-GB', { type: 'conjunction' });

/** How many tables a database has, with the linked and the damaged ones told apart: "12 tables and 1 linked table". */
export function tableTally({ tables, linkedTables, unreadableTables }: DatabaseInfo): string {
  const parts = [counted(tables.length, 'table')];
  if (linkedTables.length > 0) parts.push(counted(linkedTables.length, 'linked table'));
  if (unreadableTables.length > 0) parts.push(counted(unreadableTables.length, 'damaged table'));
  return list.format(parts);
}

/** The size of a table: "1,204 rows in 9 columns". */
export function tableSize(table: TableInfo): string {
  return `${counted(table.rowCount, 'row')} in ${counted(table.columns.length, 'column')}`;
}

/**
 * Why a linked table shows no rows, and where they are. `source` is the path of another file, or
 * the details of a connection to a server, which are told apart by their `name=value` pairs.
 */
export function linkedTableText(source: string): string {
  if (source === '') return 'Its rows are kept in another file or on a server, so this file has none to show.';
  if (source.includes('=')) return `Its rows are kept on a server (${source}), so this file has none to show.`;
  return `Its rows are kept in another file, ${source}, so this file has none to show. If you have that file, open it here.`;
}

/** What the chosen format comes out as, for one table and for several. */
export function formatHint(format: ExportFormat, tableCount: number): string {
  if (format === 'xlsx') {
    return tableCount > 1 ? 'One workbook with a sheet for each table.' : 'One workbook with the table on a sheet.';
  }
  return tableCount > 1 ? 'A ZIP file with a CSV file for each table.' : 'One CSV file.';
}

/** How much an export holds, said under the button that starts it: "5 tables, 3,014 rows in all." */
export function exportSize(plan: ExportPlan): string {
  const tables = plan.request.tables.length;
  return tables === 1 ? `${counted(plan.rows, 'row')}.` : `${counted(tables, 'table')}, ${counted(plan.rows, 'row')} in all.`;
}

/** What an export is doing, above its progress bar. */
export function exportStep(plan: ExportPlan, progress: ExportProgress | undefined): string {
  if (progress === undefined) return 'Starting';
  // Once the last row is written the file still has to be compressed and closed.
  return rowsWritten(plan, progress) >= plan.rows ? 'Finishing the file' : `Writing ${progress.table}`;
}

/** Which file an export is writing, and which of its tables it has reached: "Table 7 of 20, for records.xlsx". */
export function exportTarget(plan: ExportPlan, progress: ExportProgress | undefined): string {
  if (progress === undefined || progress.tableCount === 1) return plan.fileName;
  return `Table ${formatCount(progress.tableIndex + 1)} of ${formatCount(progress.tableCount)}, for ${plan.fileName}`;
}

/** How far an export has come, over all its tables: "4,000 of 48,210 rows". */
export function exportCount(plan: ExportPlan, progress: ExportProgress): string {
  return `${formatCount(rowsWritten(plan, progress))} of ${counted(plan.rows, 'row')}`;
}

/** A finished export as the visitor is told about it. */
export interface ExportSummary {
  /** False when something is missing that the button did not say would be: it could not be written whole, or the database had lost it. */
  whole: boolean;
  /** How much the file holds, then one sentence for each such thing. */
  sentences: string[];
}

/**
 * What a finished export holds: how much, and of how much where it took the first rows only, what
 * Excel could not take, and what a damaged file no longer had to give.
 */
export function exportSummary(
  plan: ExportPlan,
  file: Pick<ExportedFile, 'truncatedCells' | 'unreadableCells'>,
  database: Pick<DatabaseInfo, 'tables' | 'incompleteTables'>,
): ExportSummary {
  const { tables, rowLimit } = plan.request;
  const single = tables.length === 1;
  const allRows = database.tables.reduce((sum, table) => (tables.includes(table.name) ? sum + table.rowCount : sum), 0);
  const ofAll = `${formatCount(plan.rows)} of ${counted(allRows, 'row')}`;
  const holds = single ? counted(plan.rows, 'row') : `${counted(plan.rows, 'row')} from ${counted(tables.length, 'table')}`;
  const firstRows = single ? `the first ${ofAll}` : `the first ${formatCount(rowLimit ?? 0)} rows of each table: ${ofAll} in all`;
  const sentences = [`It holds ${plan.rows < allRows ? firstRows : holds}.`];

  if (file.truncatedCells > 0) {
    sentences.push(
      `${counted(file.truncatedCells, 'cell')} held more text than an Excel cell takes, which is 32,767 characters, and ${
        file.truncatedCells === 1 ? 'was' : 'were'
      } cut there. Export as CSV to keep the text whole.`,
    );
  }
  if (file.unreadableCells > 0) {
    sentences.push(
      `${counted(file.unreadableCells, 'cell says', 'cells say')} “[cannot be read]”, because the file is damaged where the value was.`,
    );
  }
  const incomplete = database.incompleteTables.filter((name) => tables.includes(name));
  if (incomplete.length > 0) {
    sentences.push(
      single
        ? `${incomplete[0]} has lost rows that the damaged file no longer holds, and they are not in the export.`
        : `${counted(incomplete.length, 'table has', 'tables have')} lost rows that the damaged file no longer holds, and they are not in the export.`,
    );
  }
  return { whole: sentences.length === 1, sentences };
}
