import { escapeText } from '@odt/xml';
import type { CellValue, ColumnType, SheetColumn } from './api';
import { MAX_COLUMNS, MAX_ROWS, columnLetters } from './cell-refs';
import { cleanCellText, escapeLookalikes } from './cell-text';
import { dateText, showsTime, typedValue } from './cell-values';
import { toSerial } from './date-serials';
import { MAIN_NS, XML_DECLARATION } from './ooxml-names';
import { SheetError } from './sheet-error';
import { DATE_STYLE, DATE_TIME_STYLE, HEADER_STYLE } from './styles-xml';
import { TextParts } from './text-parts';

/** Rows whose text is measured to fit the column widths: the header and the data rows after it. */
const MEASURED_ROWS = 1_001;
/**
 * Widths in characters. A fitted column is never narrower than Excel's default, so that numbers
 * longer than any in the measured rows still show as numbers.
 */
const NARROWEST_FITTED = 8;
const WIDEST_FITTED = 60;
const WIDEST_ALLOWED = 255;
const PADDING = 2;
/** Excel shows ##### for a date that does not fit, so a date column starts at the width of a date. */
const DATE_LENGTH = 10;
const DATE_TIME_LENGTH = 19;
const BOOLEAN_LENGTH = 5;

/**
 * One worksheet part, written row by row: the bold, frozen header first, then every row given
 * to `add`. Strings are inline, so nothing has to be kept for a shared-string table.
 */
export class SheetPart {
  private readonly columns: readonly SheetColumn[];
  private readonly types: readonly (ColumnType | undefined)[];
  private readonly selected: boolean;
  private readonly body = new TextParts();
  /** One entry for every column that may hold a cell: its letters, and the longest text measured in it. */
  private readonly letters: string[] = [];
  private readonly longest: number[] = [];
  private rowCount = 0;

  /** @param selected Whether this is the sheet a spreadsheet program shows on opening the workbook. */
  constructor(columns: readonly SheetColumn[], selected: boolean) {
    this.columns = columns;
    this.types = columns.map((column) => column.type);
    this.selected = selected;
    this.extendTo(columns.length);
    let cells = '';
    for (let c = 0; c < columns.length; c++) {
      const text = cleanCellText(columns[c].header);
      cells += stringCell(`${this.letters[c]}1`, text, ` s="${HEADER_STYLE}"`);
      this.longest[c] = Math.max(text.length, dateLength(this.types[c]));
    }
    this.endRow('1', cells);
  }

  /** True once the sheet has reached Excel's last row. */
  get isFull(): boolean {
    return this.rowCount >= MAX_ROWS;
  }

  add(row: readonly CellValue[]): void {
    if (row.length > this.letters.length) this.extendTo(row.length);
    const measuring = this.rowCount < MEASURED_ROWS;
    const rowNumber = String(this.rowCount + 1);
    let cells = '';
    for (let c = 0; c < row.length; c++) {
      const type = this.types[c];
      const value = typedValue(row[c], type);
      if (value === null) continue;
      const ref = this.letters[c] + rowNumber;
      let length: number;
      if (typeof value === 'string') {
        const text = cleanCellText(value);
        cells += stringCell(ref, text, '');
        length = text.length;
      } else if (typeof value === 'number') {
        const text = String(value);
        cells += `<c r="${ref}"><v>${text}</v></c>`;
        length = text.length;
      } else if (typeof value === 'boolean') {
        cells += `<c r="${ref}" t="b"><v>${value ? 1 : 0}</v></c>`;
        length = BOOLEAN_LENGTH;
      } else {
        const withTime = showsTime(value, type);
        const serial = toSerial(value);
        cells +=
          serial === null
            ? stringCell(ref, dateText(value, withTime), '')
            : `<c r="${ref}" s="${withTime ? DATE_TIME_STYLE : DATE_STYLE}"><v>${serial}</v></c>`;
        length = withTime ? DATE_TIME_LENGTH : DATE_LENGTH;
      }
      if (measuring && length > this.longest[c]) this.longest[c] = length;
    }
    this.endRow(rowNumber, cells);
  }

  /** The complete part. Its head is written last, because it states the size and the column widths. */
  finish(): Blob {
    const lastCell = `${columnLetters(Math.max(this.letters.length, 1) - 1)}${this.rowCount}`;
    const head =
      `${XML_DECLARATION}<worksheet xmlns="${MAIN_NS}">` +
      `<dimension ref="${lastCell === 'A1' ? 'A1' : `A1:${lastCell}`}"/>` +
      `<sheetViews><sheetView${this.selected ? ' tabSelected="1"' : ''} workbookViewId="0">` +
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft"/>' +
      '</sheetView></sheetViews>' +
      this.columnWidths() +
      '<sheetData>';
    return new Blob([head, ...this.body.parts(), '</sheetData></worksheet>']);
  }

  private extendTo(columnCount: number): void {
    if (columnCount > MAX_COLUMNS) {
      throw new SheetError(
        'too-many-columns',
        `A sheet holds at most ${MAX_COLUMNS} columns, not ${columnCount}`,
      );
    }
    for (let c = this.letters.length; c < columnCount; c++) {
      this.letters.push(columnLetters(c));
      this.longest.push(0);
    }
  }

  private endRow(rowNumber: string, cells: string): void {
    if (cells !== '') this.body.add(`<row r="${rowNumber}">${cells}</row>`);
    this.rowCount++;
  }

  private columnWidths(): string {
    let cols = '';
    for (let c = 0; c < this.letters.length; c++) {
      const given = this.columns[c]?.width;
      const fitted = Math.min(Math.max(this.longest[c] + PADDING, NARROWEST_FITTED), WIDEST_FITTED);
      const width = given !== undefined && given > 0 ? Math.min(given, WIDEST_ALLOWED) : fitted;
      cols += `<col min="${c + 1}" max="${c + 1}" width="${width}" customWidth="1"/>`;
    }
    return cols === '' ? '' : `<cols>${cols}</cols>`;
  }
}

function dateLength(type: ColumnType | undefined): number {
  if (type === 'date') return DATE_LENGTH;
  return type === 'datetime' ? DATE_TIME_LENGTH : 0;
}

/** An inline-string cell for text that is already clean, or nothing when there is no text. */
function stringCell(ref: string, text: string, style: string): string {
  if (text === '') return '';
  // Excel drops white space at either end of the text unless told to keep it.
  const keepSpace = text.charCodeAt(0) <= 0x20 || text.charCodeAt(text.length - 1) <= 0x20;
  const space = keepSpace ? ' xml:space="preserve"' : '';
  return `<c r="${ref}"${style} t="inlineStr"><is><t${space}>${escapeText(escapeLookalikes(text))}</t></is></c>`;
}
