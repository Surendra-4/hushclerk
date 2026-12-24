import type { AccessColumnType, ColumnInfo } from './api';
import type { ComplexKind } from './complex-columns';
import { StorageType, type ColumnDefinition } from './table-definition';

const TYPES: Readonly<Record<number, { type: AccessColumnType; label: string }>> = {
  [StorageType.YesNo]: { type: 'yes-no', label: 'Yes/No' },
  [StorageType.Byte]: { type: 'byte', label: 'Number (byte)' },
  [StorageType.Integer]: { type: 'integer', label: 'Number (integer)' },
  [StorageType.LongInteger]: { type: 'long-integer', label: 'Number (long integer)' },
  [StorageType.Currency]: { type: 'currency', label: 'Currency' },
  [StorageType.Single]: { type: 'single', label: 'Number (single)' },
  [StorageType.Double]: { type: 'double', label: 'Number (double)' },
  [StorageType.DateTime]: { type: 'date-time', label: 'Date/Time' },
  [StorageType.Text]: { type: 'text', label: 'Short text' },
  [StorageType.OleObject]: { type: 'ole-object', label: 'OLE object' },
  [StorageType.Memo]: { type: 'long-text', label: 'Long text' },
  [StorageType.Guid]: { type: 'guid', label: 'Replication ID' },
  [StorageType.Decimal]: { type: 'decimal', label: 'Number (decimal)' },
  [StorageType.BigInteger]: { type: 'big-integer', label: 'Large number' },
  [StorageType.DateTimeExtended]: { type: 'date-time-extended', label: 'Date/Time extended' },
};

function described(column: ColumnDefinition, complex: ComplexKind | undefined): { type: AccessColumnType; label: string } {
  if (column.type === StorageType.Complex) {
    return complex === 'attachment'
      ? { type: 'attachment', label: 'Attachment' }
      : { type: 'multi-value', label: 'Multiple values' };
  }
  if (column.type === StorageType.Memo && column.hyperlink) return { type: 'hyperlink', label: 'Hyperlink' };
  if (column.type === StorageType.Memo && column.richText) return { type: 'long-text', label: 'Long text (rich text)' };
  if (column.type === StorageType.LongInteger && column.autoNumber) return { type: 'auto-number', label: 'AutoNumber' };
  if (column.type === StorageType.Guid && column.autoNumber) return { type: 'guid', label: 'AutoNumber (replication ID)' };
  if (column.type === StorageType.Decimal && !column.calculated) {
    return { type: 'decimal', label: `Number (decimal ${column.precision},${column.scale})` };
  }
  return TYPES[column.type] ?? { type: 'binary', label: 'Binary' };
}

/** What a column is, for people: its Access type in words, and the length of a short text. */
export function columnInfo(column: ColumnDefinition, complex: ComplexKind | undefined, charSize: number): ColumnInfo {
  const { type, label } = described(column, complex);
  const info: ColumnInfo = { name: column.name, type, typeLabel: column.calculated ? `${label}, calculated` : label };
  if (type === 'text' && !column.calculated) info.size = Math.floor(column.length / charSize);
  return info;
}
