import { damaged } from './access-error';
import type { AccessCell } from './api';
import { cellReader } from './cells';
import type { DatabaseFile } from './database-file';
import { readLongValue, type ByteSpan } from './long-value';
import { readTableDefinition, type ColumnDefinition } from './table-definition';
import { TableReader, type Field } from './table-reader';
import type { TextDecoding } from './text';

/** MSysObjects, the table that lists every object in the database, always starts on this page. */
const CATALOG_PAGE = 2;
/** An object's Id is the page of its definition, with flag bits above. */
const ID_PAGE_MASK = 0x00ff_ffff;

/**
 * Values of an object's Type. They are compared whole: a report is -32764, which shares its low
 * bits with 4, and mdbtools, which masks the type, takes one for the other.
 */
export const OBJECT_TABLE = 1;
/** A table whose rows are on a database server, reached through ODBC. */
export const OBJECT_ODBC_LINK = 4;
/** A table whose rows are in another Access file, a workbook or a text file. */
export const OBJECT_FILE_LINK = 6;

const FLAG_SYSTEM = 0x8000_0000;
const FLAG_SYSTEM_TOO = 0x02;

/** One row of the catalog. */
export interface CatalogEntry {
  /** For a table, the page its definition starts on. */
  page: number;
  name: string;
  type: number;
  /** Access's own bookkeeping, which it hides. */
  system: boolean;
  /** The object's property blob, when it has one. */
  properties: Uint8Array | undefined;
  /** For a linked table: the file it points into, its name there, and the connection string. */
  database: string;
  foreignName: string;
  connect: string;
}

type CatalogCell = AccessCell | Uint8Array;

/** Reads MSysObjects. `textFor` gives the decoding of a text column. */
export function readCatalog(
  file: DatabaseFile,
  names: TextDecoding,
  textFor: (column: ColumnDefinition) => TextDecoding,
): CatalogEntry[] {
  const definition = readTableDefinition(file, CATALOG_PAGE, names);
  const span: ByteSpan = { bytes: file.bytes, start: 0, end: 0 };
  const wanted = ['id', 'name', 'type', 'flags', 'lvprop', 'database', 'foreignname', 'connect'];
  const fields: Field<CatalogCell>[] = [];
  const position = new Map<string, number>();
  for (const column of definition.columns) {
    const key = column.name.toLowerCase();
    if (!wanted.includes(key) || position.has(key)) continue;
    position.set(key, fields.length);
    fields.push({
      column,
      read:
        key === 'lvprop'
          ? (start, length) => {
              readLongValue(file, start, length, span);
              return span.bytes.slice(span.start, span.end);
            }
          : cellReader(file, column, textFor(column)),
    });
  }

  const reader = new TableReader<CatalogCell>(file, definition, fields, null);
  if (reader.lostPages > 0) throw damaged('part of its list of tables is missing');
  return reader.read(0, reader.rowCount).map((row) => {
    const cell = (key: string): CatalogCell | undefined => {
      const at = position.get(key);
      return at === undefined ? undefined : row[at];
    };
    const number = (key: string): number => {
      const value = cell(key);
      return typeof value === 'number' ? value : 0;
    };
    const text = (key: string): string => {
      const value = cell(key);
      return typeof value === 'string' ? value : '';
    };
    const flags = number('flags');
    const properties = cell('lvprop');
    return {
      page: number('id') & ID_PAGE_MASK,
      name: text('name'),
      type: number('type'),
      system: (flags & FLAG_SYSTEM) !== 0 || (flags & FLAG_SYSTEM_TOO) !== 0,
      properties: properties instanceof Uint8Array ? properties : undefined,
      database: text('database'),
      foreignName: text('foreignname'),
      connect: text('connect'),
    };
  });
}
