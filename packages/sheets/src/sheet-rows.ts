import { createNsScanner, type NsScanner } from '@odt/xml';
import { MAX_COLUMNS, MAX_ROWS, columnIndex } from './cell-refs';
import { decodeEscapes } from './cell-text';
import { booleanText } from './cell-values';
import { serialText } from './date-serials';
import { isMainNs } from './ooxml-names';
import { SheetError } from './sheet-error';
import { skipElement, stringItemText, textContent } from './string-items';

/** What a cell's attributes refer to outside its sheet part. */
export interface WorkbookContext {
  readonly sharedStrings: readonly string[];
  /** For each cell format, whether it shows numbers as dates. */
  readonly dateStyles: readonly boolean[];
  readonly date1904: boolean;
}

/** A cell of type `d` holds an ISO 8601 date instead of a serial number. */
const ISO_DATE = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}:\d{2}))?/;

/**
 * The cells of a worksheet part as text. `rows[r][c]` is the cell in row r+1 and column c+1 of the
 * sheet: blank cells before a value are '', blank rows before a row with values are empty, and
 * nothing follows the last value of a row or the last row with a value.
 */
export function readSheetRows(xml: string, context: WorkbookContext): string[][] {
  const rows: string[][] = [];
  const scanner = createNsScanner(xml);
  let row = -1;
  let column = -1;
  while (scanner.next()) {
    const kind = scanner.kind;
    if ((kind !== 'open' && kind !== 'empty') || !isMainNs(scanner.ns)) continue;
    if (scanner.local === 'row') {
      // Positions come from the references; a producer that leaves them out means "the next one".
      const reference = scanner.attr('r');
      row = reference === undefined ? row + 1 : Number(reference) - 1;
      column = -1;
    } else if (scanner.local === 'c') {
      const reference = scanner.attr('r');
      column = reference === undefined ? column + 1 : columnIndex(reference);
      if (kind === 'empty') continue;
      const text = cellText(scanner, context);
      if (text !== '') place(rows, row, column, text);
    }
  }
  return rows;
}

function place(rows: string[][], row: number, column: number, text: string): void {
  const inGrid =
    Number.isInteger(row) && row >= 0 && row < MAX_ROWS && column >= 0 && column < MAX_COLUMNS;
  if (!inGrid) throw new SheetError('corrupt', 'The sheet has a cell outside the grid');
  while (rows.length <= row) rows.push([]);
  const cells = rows[row];
  while (cells.length < column) cells.push('');
  cells[column] = text;
}

/** The text of the cell the scanner has just opened, moving past it. */
function cellText(scanner: NsScanner, context: WorkbookContext): string {
  const type = scanner.attr('t');
  const style = scanner.attr('s');
  const depth = scanner.depth;
  let value = '';
  let inline = '';
  while (scanner.next()) {
    if (scanner.kind === 'close' && scanner.depth === depth) break;
    if (scanner.kind !== 'open') continue;
    const main = isMainNs(scanner.ns);
    if (main && scanner.local === 'v') value = textContent(scanner);
    else if (main && scanner.local === 'is') inline = stringItemText(scanner);
    // A formula (`f`) is passed over: the value it last had is in `v`.
    else skipElement(scanner);
  }

  if (type === 'inlineStr') return inline;
  if (value === '') return '';
  switch (type) {
    case 's':
      return context.sharedStrings[Number(value)] ?? '';
    case 'str':
      return decodeEscapes(value);
    case 'e':
      return value;
    case 'b':
      return booleanText(value === '1' || value === 'true');
    case 'd':
      return isoDateText(value);
    default:
      return numberText(value, style !== undefined && context.dateStyles[Number(style)] === true, context.date1904);
  }
}

function numberText(value: string, isDate: boolean, date1904: boolean): string {
  const number = Number(value);
  if (Number.isNaN(number)) return value;
  const date = isDate ? serialText(number, date1904) : null;
  // Files carry all 17 digits of a double; 15 are what Excel itself works with and shows.
  return date ?? String(Number(number.toPrecision(15)));
}

function isoDateText(value: string): string {
  const match = ISO_DATE.exec(value);
  if (match === null) return value;
  const [, day, time] = match;
  return time === undefined || time === '00:00:00' ? day : `${day} ${time}`;
}
