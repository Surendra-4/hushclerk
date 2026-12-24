/**
 * Contract for @odt/sheets: write and read simple spreadsheets without a spreadsheet library.
 * Runs in browsers, Web Workers and Node 22.
 */

/** A Date is written from its UTC fields, so build dates whose UTC fields hold the wall-clock time to show. */
export type CellValue = string | number | boolean | Date | null | undefined;

export type ColumnType = 'text' | 'number' | 'date' | 'datetime' | 'boolean';

export interface SheetColumn {
  header: string;
  /** How values are written. Default: by each value's JavaScript type. */
  type?: ColumnType;
  /** Width in characters. Default: fitted to the header and a sample of the data. */
  width?: number;
}

export interface SheetInput {
  name: string;
  columns: SheetColumn[];
  rows: Iterable<CellValue[]> | AsyncIterable<CellValue[]>;
}

/**
 * Writes an .xlsx with a bold, frozen header row and real numbers and dates. Sheet names are made
 * legal and unique. A sheet longer than Excel's 1,048,576 rows continues on a following sheet.
 * Rows are consumed as a stream, so a million-row table does not need to sit in memory twice.
 */
export type WriteXlsx = (sheets: SheetInput[]) => Promise<Blob>;

export interface CsvOptions {
  delimiter?: ',' | ';' | '\t';
  /** Start with a UTF-8 byte-order mark so Excel reads non-ASCII text correctly. Default true. */
  bom?: boolean;
}

export type WriteCsv = (
  sheet: Pick<SheetInput, 'columns' | 'rows'>,
  options?: CsvOptions,
) => Promise<Blob>;

export interface SheetData {
  name: string;
  /** Cell text as a person would read it (numbers without float noise, dates as YYYY-MM-DD). Rows may be ragged. */
  rows: string[][];
}

/** Reads .xlsx/.xlsm, or delimited text (.csv, .tsv, .txt) with the delimiter and encoding detected. */
export type ReadSpreadsheet = (file: Blob, fileName: string) => Promise<SheetData[]>;
