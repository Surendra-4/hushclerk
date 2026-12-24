import { AccessError, damaged } from './access-error';
import type { AccessCell, LinkedTable, OpenOptions, OpenProgress, TableInfo } from './api';
import { OBJECT_FILE_LINK, OBJECT_ODBC_LINK, OBJECT_TABLE, readCatalog, type CatalogEntry } from './catalog';
import { UNREADABLE, cellReader } from './cells';
import { columnInfo } from './column-info';
import { ComplexColumns, type ComplexColumn } from './complex-columns';
import type { Bytes } from './crypto-helpers';
import { DatabaseFile } from './database-file';
import { readHeader, type DatabaseHeader } from './header';
import { pageDecoder } from './page-encoding';
import { readColumnProperties } from './properties';
import { StorageType, readTableDefinition, type ColumnDefinition } from './table-definition';
import { TableReader } from './table-reader';
import { codePageText, isKnownCodePage, jet4Text, type TextDecoding } from './text';

/** The size Access itself stops at. */
const MAX_FILE_BYTES = 2 * 1024 ** 3;
/** Enough of the file to read the header: one page of the larger kind. */
const HEADER_BYTES = 4096;
const READ_CHUNK = 16 * 1024 * 1024;
/** The catalog's own definition is on the third page. */
const MIN_PAGES = 3;

export interface OpenTable {
  info: TableInfo;
  reader: TableReader<AccessCell>;
}

/** A database held open: what `openDatabase` reports, and the readers behind it. */
export interface Database {
  format: string;
  /** Sorted by name. */
  tables: OpenTable[];
  linkedTables: LinkedTable[];
  unreadableTables: string[];
  incompleteTables: string[];
  codePage: number | undefined;
}

/** Names sort the way a person expects: without regard to case, and "Table 2" before "Table 10". */
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Turns anything unexpected that a broken structure causes, such as a read past the end of the file, into 'damaged'. */
function asDamaged(error: unknown, what: string): AccessError {
  return error instanceof AccessError ? error : new AccessError('damaged', `The database is damaged: ${what} cannot be read.`, { cause: error });
}

async function readAll(file: Blob, onProgress: ((progress: OpenProgress) => void) | undefined): Promise<Bytes> {
  let bytes: Bytes;
  try {
    bytes = new Uint8Array(file.size);
  } catch (error) {
    throw new AccessError('too-large', 'This database is too large for this device to hold in memory.', { cause: error });
  }
  for (let at = 0; at < file.size; at += READ_CHUNK) {
    const chunk = new Uint8Array(await file.slice(at, at + READ_CHUNK).arrayBuffer());
    bytes.set(chunk, at);
    onProgress?.({ phase: 'reading', done: at + chunk.length, total: file.size });
  }
  return bytes;
}

function checkPassword(header: DatabaseHeader, password: string | undefined): void {
  if (header.password === undefined) return;
  if (password === undefined) {
    throw new AccessError('password-required', 'This database has a password. Enter it to open the database.');
  }
  if (password !== header.password) {
    throw new AccessError('wrong-password', 'That password does not open this database.');
  }
}

/** Access hides these: its own tables, tables a user marked as system (USys), and leftovers of deleted objects (~). */
function isHiddenName(name: string): boolean {
  const lower = name.toLowerCase();
  return lower.startsWith('msys') || lower.startsWith('usys') || lower.startsWith('~');
}

/** Where a linked table's rows are, without the sign-in details a connection string may carry. */
function linkSource(entry: CatalogEntry): string {
  if (entry.database !== '') return entry.database;
  return entry.connect
    .split(';')
    .filter((part) => !/^\s*(uid|pwd|user id|password)\s*=/i.test(part) && part.trim() !== '')
    .join(';');
}

/**
 * Loads a database: reads the header, checks the password, reads the file into memory, undoes
 * any page encoding, and builds a reader for every table. Rejects with AccessError.
 */
export async function loadDatabase(
  file: Blob,
  options: OpenOptions,
  onProgress?: (progress: OpenProgress) => void,
): Promise<Database> {
  const header = readHeader(new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer()));
  if (file.size > MAX_FILE_BYTES) {
    throw new AccessError('too-large', 'This file is larger than an Access database can be (2 GB).');
  }
  if (options.codePage !== undefined && !isKnownCodePage(options.codePage)) {
    throw new RangeError(`Code page ${options.codePage} is not one this package can decode`);
  }
  checkPassword(header, options.password);
  const decode = await pageDecoder(header, options.password);

  const bytes = await readAll(file, onProgress);
  if (decode !== undefined) {
    await decode(bytes, (done) => onProgress?.({ phase: 'decrypting', done, total: bytes.length }));
  }
  const databaseFile = new DatabaseFile(bytes, header.format);
  if (databaseFile.pageCount < MIN_PAGES) throw damaged('the file ends before its list of tables');

  const legacyCodePage = header.format.codePageText ? (options.codePage ?? header.codePage) : undefined;
  const decodings = new Map<number, TextDecoding>();
  const decoding = (codePage: number): TextDecoding => {
    let found = decodings.get(codePage);
    if (found === undefined) decodings.set(codePage, (found = codePageText(codePage)));
    return found;
  };
  const names = legacyCodePage === undefined ? jet4Text : decoding(legacyCodePage);
  // An Access 97 column records its own code page; a caller's choice overrides it, since it is
  // only given when the recorded one produced the wrong letters.
  const textFor = (column: ColumnDefinition): TextDecoding => {
    if (legacyCodePage === undefined) return jet4Text;
    const own = options.codePage === undefined && isKnownCodePage(column.codePage);
    return decoding(own ? column.codePage : legacyCodePage);
  };

  let catalog: CatalogEntry[];
  try {
    catalog = readCatalog(databaseFile, names, textFor);
  } catch (error) {
    throw asDamaged(error, 'its list of tables');
  }
  const complexColumns = new ComplexColumns(databaseFile, catalog, names, textFor);

  const tables: OpenTable[] = [];
  const unreadableTables: string[] = [];
  const incompleteTables: string[] = [];
  const linkedTables: LinkedTable[] = [];
  for (const entry of catalog) {
    if (entry.system || isHiddenName(entry.name)) continue;
    if (entry.type === OBJECT_FILE_LINK || entry.type === OBJECT_ODBC_LINK) {
      linkedTables.push({ name: entry.name, source: linkSource(entry) });
    } else if (entry.type === OBJECT_TABLE) {
      try {
        const table = openTable(databaseFile, entry, names, textFor, complexColumns);
        tables.push(table);
        if (table.reader.lostPages > 0) incompleteTables.push(entry.name);
      } catch {
        unreadableTables.push(entry.name);
      }
    }
  }
  tables.sort((a, b) => byName.compare(a.info.name, b.info.name));
  linkedTables.sort((a, b) => byName.compare(a.name, b.name));
  unreadableTables.sort(byName.compare);
  incompleteTables.sort(byName.compare);

  return { format: header.label, tables, linkedTables, unreadableTables, incompleteTables, codePage: legacyCodePage };
}

/** A complex column whose description is damaged does not fail its table: only its own cells read as unreadable. */
function findComplex(complexColumns: ComplexColumns, column: ColumnDefinition): ComplexColumn | undefined {
  try {
    return complexColumns.find(column);
  } catch {
    return undefined;
  }
}

function openTable(
  file: DatabaseFile,
  entry: CatalogEntry,
  names: TextDecoding,
  textFor: (column: ColumnDefinition) => TextDecoding,
  complexColumns: ComplexColumns,
): OpenTable {
  const definition = readTableDefinition(file, entry.page, names);
  const properties =
    entry.properties === undefined
      ? undefined
      : readColumnProperties({ bytes: entry.properties, start: 0, end: entry.properties.length }, names);

  const shown: { column: ColumnDefinition; complex: ComplexColumn | undefined }[] = [];
  for (const column of definition.columns) {
    const own = properties?.get(column.name.toLowerCase());
    column.richText = own?.richText ?? false;
    // The definition of a calculated column gives a stand-in type; the real one is a property.
    if (column.calculated && own?.resultType !== undefined) column.type = own.resultType;
    const complex = column.type === StorageType.Complex ? findComplex(complexColumns, column) : undefined;
    if (complex?.kind !== 'version-history') shown.push({ column, complex });
  }

  const reader = new TableReader<AccessCell>(
    file,
    definition,
    shown.map(({ column, complex }) => ({ column, read: cellReader(file, column, textFor(column), complex?.values) })),
    UNREADABLE,
  );
  const charSize = file.format.codePageText ? 1 : 2;
  return {
    info: {
      name: entry.name,
      rowCount: reader.rowCount,
      columns: shown.map(({ column, complex }) => columnInfo(column, complex?.kind, charSize)),
    },
    reader,
  };
}
