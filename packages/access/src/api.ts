/**
 * Contract for @odt/access: open a Microsoft Access database (.mdb, .accdb), list its tables,
 * page through their rows and export them to .xlsx or CSV, entirely on the visitor's machine.
 * Runs in browsers, Web Workers and Node 22.
 *
 * A database stays open, in memory, between calls: `openDatabase` returns an id, the other
 * functions take it. Every argument and result is plain data and every callback is an argument
 * of its own, so the four functions can be handed to a worker bridge as they are:
 *
 * ```ts
 * // access.worker.ts
 * expose({ openDatabase, readRows, exportTables, closeDatabase });
 * ```
 *
 * The database lives in that worker; ending the worker is also how a long open or export is
 * cancelled.
 */

export type AccessErrorCode =
  /** The file is not an Access database. */
  | 'not-access'
  /** An Access format newer than the ones this package reads. */
  | 'unsupported-version'
  /** Encrypted with a method this package cannot undo. */
  | 'unsupported-encryption'
  /** The database has a password and none was given. */
  | 'password-required'
  | 'wrong-password'
  /** The file is cut short, or its structure cannot be followed. */
  | 'damaged'
  /** Larger than an Access database can be, or than this device can hold in memory. */
  | 'too-large';

export interface OpenOptions {
  /** The database password. Ignored when the file has none. */
  password?: string;
  /**
   * Windows code page of the text in an Access 97 file, for a file whose own record of it is
   * wrong (text shows as wrong letters). 1251 is Cyrillic, 932 Japanese, 936 Simplified Chinese.
   * Ignored for later formats, which store Unicode.
   */
  codePage?: number;
}

export interface OpenProgress {
  /** 'decrypting' only happens for an encrypted file. */
  phase: 'reading' | 'decrypting';
  /** Bytes handled so far in this phase, and the size of the file. */
  done: number;
  total: number;
}

export type AccessColumnType =
  | 'text'
  | 'long-text'
  | 'hyperlink'
  | 'byte'
  | 'integer'
  | 'long-integer'
  | 'big-integer'
  | 'single'
  | 'double'
  | 'decimal'
  | 'currency'
  | 'auto-number'
  | 'yes-no'
  | 'date-time'
  | 'date-time-extended'
  | 'guid'
  | 'ole-object'
  | 'binary'
  | 'attachment'
  | 'multi-value';

/**
 * One cell, as a screen or a spreadsheet can use it. Null is an empty (Null) field, which is
 * different from '' and from 0.
 *
 * - text, long-text: the text. Rich text loses its formatting tags.
 * - hyperlink: the address, or "text shown (address)" when the link shows other text.
 * - yes-no: a boolean.
 * - byte, integer, long-integer, auto-number, single, double: a number.
 * - currency, decimal, big-integer: a number, or the exact digits as a string when the value has
 *   more than the 15 significant digits a spreadsheet keeps.
 * - date-time: a Date whose UTC fields hold the stored wall-clock time, to the second. A time
 *   without a date, which Access stores on its day zero (1899-12-30), is the string "HH:MM:SS".
 * - date-time-extended: the string "YYYY-MM-DD HH:MM:SS.fffffff".
 * - guid: "{XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX}".
 * - ole-object, binary: a placeholder with the size, such as "[OLE object, 24.5 KB]".
 * - attachment: the file names with their sizes; multi-value: the values, separated by "; ".
 *
 * In a damaged file, a value that can no longer be read is the string "[cannot be read]".
 */
export type AccessCell = string | number | boolean | Date | null;

export interface ColumnInfo {
  name: string;
  type: AccessColumnType;
  /** The type in words: "Short text", "Number (long integer)", "Date/Time". */
  typeLabel: string;
  /** The most characters a `text` column holds. Absent for every other type. */
  size?: number;
}

export interface TableInfo {
  name: string;
  /** Rows that `readRows` and `exportTables` will give: counted from the data, not from the file's own tally. */
  rowCount: number;
  /** In the order Access shows them. */
  columns: ColumnInfo[];
}

/** A table whose rows are kept in another file or on a server, so this file has none to show. */
export interface LinkedTable {
  name: string;
  /** Where the rows are: the path of the other database or workbook, or the server's connection details without sign-in names. */
  source: string;
}

export interface DatabaseInfo {
  /** Pass this to `readRows`, `exportTables` and `closeDatabase`. */
  id: number;
  /** The file format in words: "Access 2000–2003 (.mdb)". */
  format: string;
  /** The tables people made, sorted by name. Access's own system tables are left out. */
  tables: TableInfo[];
  linkedTables: LinkedTable[];
  /** Names of tables whose definition is damaged, so that nothing of them can be read. Empty for a healthy file. */
  unreadableTables: string[];
  /**
   * Names of tables, among `tables`, that have lost rows: the file ends before them, as a download
   * or copy that did not finish leaves it, or is damaged where they were. The rows that remain
   * are the ones counted and read. Empty for a healthy file.
   */
  incompleteTables: string[];
  /** For an Access 97 file, the Windows code page its text was read with. Absent for later formats. */
  codePage?: number;
}

export interface ExportOptions {
  format: 'xlsx' | 'csv';
  /** Names of the tables to export, in this order. Default: every table. */
  tables?: readonly string[];
  /** Field separator for CSV. Default ','. */
  delimiter?: ',' | ';' | '\t';
  /** The most rows to write of each table: its first rows, in storage order. Default: every row. */
  rowLimit?: number;
}

export interface ExportProgress {
  /** The table being written, its position among the tables of this export (from 0), and how many there are. */
  table: string;
  tableIndex: number;
  tableCount: number;
  /** Rows of this table written so far, and how many of its rows this export writes. */
  rows: number;
  totalRows: number;
}

export interface ExportedFile {
  blob: Blob;
  /** 'zip' when several tables were exported as CSV: one .csv per table. */
  extension: 'xlsx' | 'csv' | 'zip';
  /** Cells whose text was cut at Excel's limit of 32,767 characters. Always 0 for CSV. */
  truncatedCells: number;
  /** Cells written as "[cannot be read]" because the file is damaged there. 0 for a healthy file. */
  unreadableCells: number;
}

/**
 * Loads a database into memory and reads its catalog. A file may be as large as Access allows
 * (2 GB) if the device can hold it. Rejects with AccessError. An `onProgress` that throws stops
 * the opening, which then rejects with what was thrown.
 */
export type OpenDatabase = (
  file: Blob,
  options?: OpenOptions,
  onProgress?: (progress: OpenProgress) => void,
) => Promise<DatabaseInfo>;

/**
 * Rows `offset` to `offset + limit` of a table, in the order they are stored; each row has one
 * cell per column. Reading any part of a table costs the same, so a grid can jump around.
 */
export type ReadRows = (databaseId: number, table: string, offset: number, limit: number) => AccessCell[][];

/**
 * Writes tables to one .xlsx (a sheet per table), one .csv, or a .zip of .csv files when several
 * tables are exported as CSV. Numbers, dates and yes/no values are written as such.
 *
 * `onProgress` is called before each table and after every batch of rows. What it returns is
 * awaited: when that is a promise the export waits for it before reading on, which is where a
 * worker can answer its other calls; when it throws or rejects the export stops and rejects with
 * the same error.
 */
export type ExportTables = (
  databaseId: number,
  options: ExportOptions,
  onProgress?: (progress: ExportProgress) => unknown,
) => Promise<ExportedFile>;

/** Lets go of a database's memory. Its id stops working. */
export type CloseDatabase = (databaseId: number) => void;
