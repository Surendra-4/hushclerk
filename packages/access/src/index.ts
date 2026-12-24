import type { CloseDatabase, ExportTables, OpenDatabase, ReadRows } from './api';
import { exportDatabase } from './export-tables';
import { loadDatabase, type Database, type OpenTable } from './open-database';

export type {
  AccessCell,
  AccessColumnType,
  AccessErrorCode,
  CloseDatabase,
  ColumnInfo,
  DatabaseInfo,
  ExportOptions,
  ExportProgress,
  ExportTables,
  ExportedFile,
  LinkedTable,
  OpenDatabase,
  OpenOptions,
  OpenProgress,
  ReadRows,
  TableInfo,
} from './api';
export { AccessError } from './access-error';

const databases = new Map<number, Database>();
let lastId = 0;

function opened(databaseId: number): Database {
  const database = databases.get(databaseId);
  if (database === undefined) throw new RangeError(`No database is open under id ${databaseId}`);
  return database;
}

function tableOf(database: Database, name: string): OpenTable {
  const table = database.tables.find((candidate) => candidate.info.name === name);
  if (table === undefined) throw new RangeError(`The database has no table named "${name}"`);
  return table;
}

/**
 * Opens a database from a file the visitor chose and keeps it in memory until `closeDatabase`.
 * Resolves to its format, its tables with their columns and row counts, and the id the other
 * functions take.
 *
 * A file of up to 2 GB, the most Access allows, is accepted; it is held in memory whole, so a
 * device short of memory rejects a large one as 'too-large'. A password-protected .mdb or an
 * encrypted .accdb needs `options.password`: without it the promise rejects with
 * 'password-required', with the wrong one 'wrong-password'.
 *
 * Rejects with AccessError: 'not-access', 'unsupported-version', 'unsupported-encryption',
 * 'password-required', 'wrong-password', 'damaged' or 'too-large'. An `onProgress` that throws
 * stops the opening, which rejects with what it threw.
 */
export const openDatabase: OpenDatabase = async (file, options, onProgress) => {
  const database = await loadDatabase(file, options ?? {}, onProgress);
  const id = ++lastId;
  databases.set(id, database);
  return {
    id,
    format: database.format,
    tables: database.tables.map((table) => table.info),
    linkedTables: database.linkedTables,
    unreadableTables: database.unreadableTables,
    incompleteTables: database.incompleteTables,
    ...(database.codePage === undefined ? {} : { codePage: database.codePage }),
  };
};

/**
 * Rows `offset` to `offset + limit` of a table, each an array with one cell per column of the
 * table's `columns`. Rows come in the order they are stored, which is the order they were added
 * in unless rows were deleted and their space reused. Any stretch of a table is found directly,
 * without reading what comes before it.
 *
 * Damage does not make this throw: a value the file no longer holds intact comes back as
 * "[cannot be read]". Throws RangeError for an id or a table name that is not open.
 */
export const readRows: ReadRows = (databaseId, table, offset, limit) =>
  tableOf(opened(databaseId), table).reader.read(offset, limit);

/**
 * Exports tables of an open database: to one .xlsx with a sheet per table, to one .csv, or to a
 * .zip with a .csv per table when several tables are exported as CSV. `options.rowLimit` keeps
 * the export to the first rows of each table.
 *
 * `onProgress` is called at the start of each table and after every couple of thousand rows. If
 * it returns a promise, the export waits for it before reading on: the place for a worker to let
 * its other calls through. If it throws or rejects, the export stops and rejects with that error,
 * which is how an export is cancelled without ending the worker that holds the database.
 *
 * Numbers are written as numbers, dates as dates, yes/no as TRUE/FALSE. A currency, decimal or
 * large-number value with more than 15 significant digits is written as text so that no digit is
 * rounded away. Text longer than a spreadsheet cell holds is cut in .xlsx and counted in
 * `truncatedCells`; CSV keeps it whole. Values a damaged file no longer holds are written as
 * "[cannot be read]" and counted in `unreadableCells`.
 *
 * Rejects with RangeError for an id or a table name that is not open, when there is no table to
 * export, or for a row limit that is not a number from 0 up.
 */
export const exportTables: ExportTables = async (databaseId, options, onProgress) =>
  exportDatabase(opened(databaseId), options, onProgress);

/** Releases an open database. Its id stops working; closing an id twice does nothing. */
export const closeDatabase: CloseDatabase = (databaseId) => {
  databases.delete(databaseId);
};
