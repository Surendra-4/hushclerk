import type { CellValue, ColumnType } from './api';

/** A value ready to be written by its JavaScript type. Null is a blank cell. */
export type WritableValue = string | number | boolean | Date | null;

const MS_PER_DAY = 86_400_000;
const DECIMAL_NUMBER = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * Applies a column's type to one value. A text column turns every value into text; a number
 * column reads text that is a decimal number as that number; a boolean column reads the words
 * "true" and "false". Nothing else is converted: text that is no number stays text in a number
 * column, instead of disappearing. Values without content (null, NaN, an invalid Date) are blank.
 */
export function typedValue(value: CellValue, type: ColumnType | undefined): WritableValue {
  if (value === null || value === undefined) return null;
  switch (typeof value) {
    case 'string':
      if (type === 'number') return numberFromText(value) ?? value;
      if (type === 'boolean') return booleanFromText(value) ?? value;
      return value;
    case 'number':
      if (!Number.isFinite(value)) return null;
      return type === 'text' ? String(value) : value;
    case 'boolean':
      return type === 'text' ? booleanText(value) : value;
    default:
      if (Number.isNaN(value.getTime())) return null;
      return type === 'text' ? dateText(value, showsTime(value, type)) : value;
  }
}

/** Whether a date is written with its time of day: the column's type decides, else the value itself. */
export function showsTime(date: Date, type: ColumnType | undefined): boolean {
  if (type === 'date') return false;
  if (type === 'datetime') return true;
  return date.getTime() % MS_PER_DAY !== 0;
}

/** YYYY-MM-DD, or YYYY-MM-DD HH:MM:SS, from the date's UTC fields. */
export function dateText(date: Date, withTime: boolean): string {
  const iso = date.toISOString();
  const split = iso.indexOf('T');
  const day = iso.slice(0, split);
  return withTime ? `${day} ${iso.slice(split + 1, split + 9)}` : day;
}

export function booleanText(value: boolean): string {
  return value ? 'TRUE' : 'FALSE';
}

function numberFromText(text: string): number | undefined {
  const trimmed = text.trim();
  if (!DECIMAL_NUMBER.test(trimmed)) return undefined;
  const value = Number(trimmed);
  return Number.isFinite(value) ? value : undefined;
}

function booleanFromText(text: string): boolean | undefined {
  const word = text.trim().toLowerCase();
  if (word === 'true') return true;
  if (word === 'false') return false;
  return undefined;
}
