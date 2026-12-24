import { damaged } from './access-error';
import { PAGE_TYPE_TABLE_DEFINITION, type DatabaseFile } from './database-file';
import { COLUMN_COMPLEX_ID, COLUMN_PRECISION, COLUMN_SCALE } from './jet-format';
import type { TextDecoding } from './text';

/** The type codes a column definition stores. */
export const StorageType = {
  YesNo: 0x01,
  Byte: 0x02,
  Integer: 0x03,
  LongInteger: 0x04,
  Currency: 0x05,
  Single: 0x06,
  Double: 0x07,
  DateTime: 0x08,
  Binary: 0x09,
  Text: 0x0a,
  OleObject: 0x0b,
  Memo: 0x0c,
  Guid: 0x0f,
  Decimal: 0x10,
  Complex: 0x12,
  BigInteger: 0x13,
  DateTimeExtended: 0x14,
} as const;

const FLAG_FIXED_LENGTH = 0x01;
const FLAG_AUTO_NUMBER = 0x04;
const FLAG_AUTO_GUID = 0x40;
const FLAG_HYPERLINK = 0x80;
/** A calculated column: its values are wrapped, and its result type is in the column's properties. */
const EXTRA_CALCULATED = 0xc0;
/** In the hidden table behind an attachment or multi-value column: the column that says which row a value belongs to. */
const EXTRA_COMPLEX_KEY = 0x08;

/** Definition pages after the first repeat an 8-byte page header before the data continues. */
const CONTINUATION_HEADER = 8;
const NEXT_PAGE = 4;

export interface ColumnDefinition {
  name: string;
  /** A StorageType code. For a calculated column, the type of its result once properties are applied. */
  type: number;
  /** Which bit of a row's null mask is this column's. Numbers of deleted columns are not reused. */
  number: number;
  /** For a variable-length column: its place in a row's table of offsets. */
  variableIndex: number;
  /** For a fixed-length column: its offset in the fixed part of a row. */
  fixedOffset: number;
  /** Declared length in bytes. */
  length: number;
  fixedLength: boolean;
  autoNumber: boolean;
  hyperlink: boolean;
  calculated: boolean;
  complexKey: boolean;
  /** Digits in all and digits after the point, for a Decimal column. */
  precision: number;
  scale: number;
  /** Windows code page of an Access 97 text column; 0 when the definition does not say. */
  codePage: number;
  /** Row of MSysComplexColumns that describes an attachment or multi-value column. */
  complexId: number;
  /** Long text that holds HTML, per the column's TextFormat property. */
  richText: boolean;
}

export interface TableDefinition {
  /** First page of the definition. Data pages name it as their owner. */
  page: number;
  /** In the order the definition lists them, which is the order Access shows them in. */
  columns: ColumnDefinition[];
  /** Variable-length columns ever defined: rows have a table of offsets only when this is not 0. */
  variableColumnCount: number;
  /** Row pointer to the map of pages holding the table's rows. */
  ownedPagesPointer: number;
}

/** A definition's bytes: the first page, then every continuation page without its header. */
function gather(file: DatabaseFile, page: number): Uint8Array<ArrayBuffer> {
  const { bytes, view, format } = file;
  const first = file.typedPageStart(page, PAGE_TYPE_TABLE_DEFINITION);
  let next = view.getUint32(first + NEXT_PAGE, true);
  if (next === 0) return bytes.subarray(first, first + format.pageSize);

  const parts = [bytes.subarray(first, first + format.pageSize)];
  const seen = new Set([page]);
  while (next !== 0) {
    if (seen.has(next)) throw damaged('a table definition loops back on itself');
    seen.add(next);
    const start = file.typedPageStart(next, PAGE_TYPE_TABLE_DEFINITION);
    parts.push(bytes.subarray(start + CONTINUATION_HEADER, start + format.pageSize));
    next = view.getUint32(start + NEXT_PAGE, true);
  }
  const whole = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  let at = 0;
  for (const part of parts) {
    whole.set(part, at);
    at += part.length;
  }
  return whole;
}

/** Reads the table definition that starts on `page`. Column names are decoded with `names`. */
export function readTableDefinition(file: DatabaseFile, page: number, names: TextDecoding): TableDefinition {
  const { tableDefinition: layout, column: entry, countSize } = file.format;
  const bytes = gather(file, page);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const columnCount = view.getUint16(layout.columnCount, true);
  const indexCount = view.getInt32(layout.indexCount, true);
  const entries = layout.indexEntries + indexCount * layout.indexEntrySize;
  let nameAt = entries + columnCount * entry.size;
  if (indexCount < 0 || nameAt > bytes.length) throw damaged('a table definition is cut short');

  const columns: ColumnDefinition[] = [];
  for (let index = 0; index < columnCount; index++) {
    const at = entries + index * entry.size;
    const type = bytes[at];
    const flags = bytes[at + entry.flags];
    const extraFlags = entry.extraFlags === undefined ? 0 : bytes[at + entry.extraFlags];

    const nameLength = countSize === 2 ? view.getUint16(nameAt, true) : bytes[nameAt];
    nameAt += countSize;
    if (nameAt + nameLength > bytes.length) throw damaged('a table definition is cut short');
    const name = names(bytes, nameAt, nameAt + nameLength);
    nameAt += nameLength;

    const decimal = type === StorageType.Decimal;
    columns.push({
      name,
      type,
      number: view.getUint16(at + entry.number, true),
      variableIndex: view.getUint16(at + entry.variableIndex, true),
      fixedOffset: view.getUint16(at + entry.fixedOffset, true),
      length: view.getUint16(at + entry.length, true),
      fixedLength: (flags & FLAG_FIXED_LENGTH) !== 0,
      autoNumber: (flags & (FLAG_AUTO_NUMBER | FLAG_AUTO_GUID)) !== 0,
      hyperlink: (flags & FLAG_HYPERLINK) !== 0,
      calculated: (extraFlags & EXTRA_CALCULATED) !== 0,
      complexKey: (extraFlags & EXTRA_COMPLEX_KEY) !== 0,
      precision: decimal ? bytes[at + COLUMN_PRECISION] : 0,
      scale: decimal ? bytes[at + COLUMN_SCALE] : 0,
      codePage: entry.codePage === undefined ? 0 : view.getUint16(at + entry.codePage, true),
      complexId: type === StorageType.Complex ? view.getInt32(at + COLUMN_COMPLEX_ID, true) : 0,
      richText: false,
    });
  }

  return {
    page,
    columns,
    variableColumnCount: view.getUint16(layout.variableColumnCount, true),
    ownedPagesPointer: view.getUint32(layout.ownedPages, true),
  };
}
