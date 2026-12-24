import { writeCsv, writeXlsx, type SheetColumn } from '@odt/sheets';
import { createZip, type ZipInput } from '@odt/zip';
import type { AccessCell, ExportOptions, ExportProgress, ExportedFile } from './api';
import { FileNames } from './file-names';
import type { Database, OpenTable } from './open-database';

/** Rows read, and reported, at a time. */
const BATCH = 2000;
/** The most characters Excel keeps in a cell; the workbook writer cuts longer text there. */
const MAX_CELL_LENGTH = 32_767;
const ZIP_MIME_TYPE = 'application/zip';

function chosenTables(database: Database, names: readonly string[] | undefined): OpenTable[] {
  if (names === undefined) return database.tables;
  return names.map((name) => {
    const table = database.tables.find((candidate) => candidate.info.name === name);
    if (table === undefined) throw new RangeError(`The database has no table named "${name}"`);
    return table;
  });
}

/** Fields that were read as unreadable so far, over these tables; the same table may be listed twice. */
function unreadableFields(tables: readonly OpenTable[]): number {
  let total = 0;
  for (const table of new Set(tables)) total += table.reader.unreadableFields;
  return total;
}

/** Whether the workbook writer will cut this cell: it counts a CR LF line end as one character. */
function isTooLong(cell: AccessCell): boolean {
  return typeof cell === 'string' && cell.length > MAX_CELL_LENGTH && cell.replaceAll('\r\n', '\n').length > MAX_CELL_LENGTH;
}

/**
 * Writes the chosen tables of an open database to a workbook, a CSV file, or a zip of CSV files.
 * Columns are left untyped, so each cell is written by what it is: a number as a number, a Date
 * as a date (with its time when it has one), and digits too long for a number as text.
 */
export async function exportDatabase(
  database: Database,
  options: ExportOptions,
  onProgress?: (progress: ExportProgress) => unknown,
): Promise<ExportedFile> {
  const tables = chosenTables(database, options.tables);
  if (tables.length === 0) throw new RangeError('There are no tables to export');
  const rowLimit = options.rowLimit ?? Infinity;
  if (!(rowLimit >= 0)) throw new RangeError(`The row limit must be a number from 0 up, not ${rowLimit}`);
  const workbook = options.format === 'xlsx';
  const unreadableBefore = unreadableFields(tables);
  let truncatedCells = 0;
  const finished = (blob: Blob, extension: ExportedFile['extension']): ExportedFile => ({
    blob,
    extension,
    truncatedCells,
    unreadableCells: unreadableFields(tables) - unreadableBefore,
  });

  const columns = (table: OpenTable): SheetColumn[] => table.info.columns.map((column) => ({ header: column.name }));
  async function* rows(table: OpenTable, tableIndex: number): AsyncGenerator<AccessCell[]> {
    const totalRows = Math.min(table.info.rowCount, Math.floor(rowLimit));
    // Awaited, so that a caller can hold the export here while its worker answers other calls, or end it by rejecting.
    const report = (done: number): unknown =>
      onProgress?.({ table: table.info.name, tableIndex, tableCount: tables.length, rows: done, totalRows });
    await report(0);
    for (let offset = 0; offset < totalRows; offset += BATCH) {
      const batch = table.reader.read(offset, Math.min(BATCH, totalRows - offset));
      for (const row of batch) {
        if (workbook) for (const cell of row) if (isTooLong(cell)) truncatedCells++;
        yield row;
      }
      await report(offset + batch.length);
    }
  }

  if (workbook) {
    const sheets = tables.map((table, index) => ({ name: table.info.name, columns: columns(table), rows: rows(table, index) }));
    return finished(await writeXlsx(sheets), 'xlsx');
  }

  const csv = (table: OpenTable, index: number): Promise<Blob> =>
    writeCsv({ columns: columns(table), rows: rows(table, index) }, { delimiter: options.delimiter });
  if (tables.length === 1) return finished(await csv(tables[0], 0), 'csv');

  const fileNames = new FileNames();
  async function* entries(): AsyncGenerator<ZipInput> {
    for (const [index, table] of tables.entries()) {
      yield { name: fileNames.claim(table.info.name, 'csv'), data: await csv(table, index), compress: true };
    }
  }
  const zip = await createZip(entries());
  return finished(new Blob([zip], { type: ZIP_MIME_TYPE }), 'zip');
}
