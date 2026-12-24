import { damaged } from './access-error';
import type { AccessCell } from './api';
import { byteSize } from './byte-size';
import type { DatabaseFile } from './database-file';
import { hyperlinkText } from './hyperlink';
import { longValueLength, readLongValue, type ByteSpan } from './long-value';
import { plainText } from './rich-text';
import { StorageType, type ColumnDefinition } from './table-definition';
import type { FieldReader } from './table-reader';
import type { TextDecoding } from './text';
import { bigInteger, calculatedNumeric, currency, dateTime, dateTimeExtended, guid, numeric, single } from './values';

/** What stands in a cell whose value the file no longer holds intact. */
export const UNREADABLE = '[cannot be read]';

/** The values a row's complex-column id stands for, as one cell. Throws when they cannot be read. */
export type ComplexValues = (id: number) => AccessCell;

/**
 * A calculated column stores each result wrapped: 16 bytes this package has no use for, the
 * length of the result, then the result itself.
 */
const WRAPPER_LENGTH_AT = 16;
const WRAPPER_DATA_AT = 20;
/** A calculated Decimal carries its own layout: a length, the scale, the sign, then the magnitude. */
const CALCULATED_DECIMAL_HEADER = 4;
const MAX_DECIMAL_BYTES = 16;

type CellReader = FieldReader<AccessCell>;

/** A reader for a value of `size` bytes; a shorter field, as a damaged or wrapped-empty one is, reads as Null. */
function sized(size: number, read: (start: number) => AccessCell): CellReader {
  return (start, length) => (length < size ? null : read(start));
}

/** What stands in a cell for bytes that are not text: what they are and how much there is. Nothing, for no bytes. */
function placeholder(what: string, size: number): string {
  return size === 0 ? '' : `[${what}, ${byteSize(size)}]`;
}

function unwrapped(file: DatabaseFile, read: CellReader): CellReader {
  return (start, length) => {
    if (length < WRAPPER_DATA_AT) return read(start, length);
    const declared = file.view.getUint32(start + WRAPPER_LENGTH_AT, true);
    return read(start + WRAPPER_DATA_AT, Math.min(declared, length - WRAPPER_DATA_AT));
  };
}

function unwrapSpan(span: ByteSpan): void {
  const { bytes, start } = span;
  if (span.end - start < WRAPPER_DATA_AT) return;
  const at = start + WRAPPER_LENGTH_AT;
  const declared = (bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16) | (bytes[at + 3] << 24)) >>> 0;
  span.start = start + WRAPPER_DATA_AT;
  span.end = Math.min(span.end, span.start + declared);
}

function calculatedDecimal({ view }: DatabaseFile): CellReader {
  return (start, length) => {
    if (length < CALCULATED_DECIMAL_HEADER + 4) return null;
    const declared = view.getUint16(start, true);
    // The declared length counts the scale and sign bytes with the magnitude; 0 means "the rest of the field".
    const available = (declared > 0 ? declared : length - 2) - 2;
    const magnitudeLength = Math.min(available & ~3, MAX_DECIMAL_BYTES, (length - CALCULATED_DECIMAL_HEADER) & ~3);
    if (magnitudeLength < 4) return null;
    const scale = view.getUint8(start + 2);
    const negative = view.getUint8(start + 3) !== 0;
    return calculatedNumeric(view, start + CALCULATED_DECIMAL_HEADER, magnitudeLength, scale, negative);
  };
}

function longText(file: DatabaseFile, column: ColumnDefinition, text: TextDecoding): CellReader {
  const span: ByteSpan = { bytes: file.bytes, start: 0, end: 0 };
  return (start, length) => {
    readLongValue(file, start, length, span);
    if (column.calculated) unwrapSpan(span);
    const value = text(span.bytes, span.start, span.end);
    if (column.hyperlink) return hyperlinkText(value);
    return column.richText ? plainText(value) : value;
  };
}

function plainReader(file: DatabaseFile, column: ColumnDefinition, text: TextDecoding, complex: ComplexValues | undefined): CellReader {
  const { bytes, view } = file;
  switch (column.type) {
    case StorageType.YesNo:
      // Only a calculated yes/no is stored as a field; a plain one is the column's bit in the null mask.
      return (start, length) => length > 0 && bytes[start] !== 0;
    case StorageType.Byte:
      return sized(1, (start) => bytes[start]);
    case StorageType.Integer:
      return sized(2, (start) => view.getInt16(start, true));
    case StorageType.LongInteger:
      return sized(4, (start) => view.getInt32(start, true));
    case StorageType.Currency:
      return sized(8, (start) => currency(view, start));
    case StorageType.Single:
      return sized(4, (start) => single(view, start));
    case StorageType.Double:
      return sized(8, (start) => view.getFloat64(start, true));
    case StorageType.DateTime:
      return sized(8, (start) => dateTime(view, start));
    case StorageType.Guid:
      return sized(16, (start) => guid(bytes, start));
    case StorageType.Decimal:
      return column.calculated ? calculatedDecimal(file) : sized(17, (start) => numeric(view, start, column.scale));
    case StorageType.BigInteger:
      return sized(8, (start) => bigInteger(view, start));
    case StorageType.DateTimeExtended:
      return sized(42, (start) => dateTimeExtended(bytes, start));
    case StorageType.Text:
      return (start, length) => text(bytes, start, start + length);
    case StorageType.Memo:
      return longText(file, column, text);
    case StorageType.OleObject:
      return (start, length) => placeholder('OLE object', longValueLength(file, start, length));
    case StorageType.Complex:
      if (complex !== undefined) return sized(4, (start) => complex(view.getInt32(start, true)));
      return () => {
        throw damaged('the database does not say where the values of an attachment or multi-value column are');
      };
  }
  return (_start, length) => placeholder('Binary data', length);
}

/**
 * How to turn the stored bytes of one column into a cell. `text` decodes the column's text;
 * `complex` supplies the values of an attachment or multi-value column.
 */
export function cellReader(
  file: DatabaseFile,
  column: ColumnDefinition,
  text: TextDecoding,
  complex?: ComplexValues,
): CellReader {
  const read = plainReader(file, column, text, complex);
  // A calculated long text is unwrapped after its pieces are gathered, not before.
  return column.calculated && column.type !== StorageType.Memo ? unwrapped(file, read) : read;
}
