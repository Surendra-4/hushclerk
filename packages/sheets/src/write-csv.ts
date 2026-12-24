import type { WriteCsv } from './api';
import { booleanText, dateText, showsTime, typedValue } from './cell-values';
import { TextParts } from './text-parts';

const BYTE_ORDER_MARK = '\uFEFF';
const LINE_END = '\r\n';

/**
 * Writes delimited text as RFC 4180 describes it: a header line, then one line per row, CRLF line
 * ends, and quotes around a field only when it holds the delimiter, a quote or a line break.
 * Dates are written from their UTC fields as YYYY-MM-DD, with HH:MM:SS for a `datetime` column
 * or, in an untyped column, a value that has a time of day. Short rows are padded to the header.
 */
export const writeCsv: WriteCsv = async (sheet, options) => {
  const delimiter = options?.delimiter ?? ',';
  const bom = options?.bom !== false;
  const special = new RegExp(`["${delimiter}\r\n]`);
  const quoted = (text: string): string =>
    special.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  // A line that is one empty field would be a blank line, which many readers skip.
  const line = (fields: string): string => (fields === '' ? '""' : fields) + LINE_END;

  const types = sheet.columns.map((column) => column.type);
  const headers = sheet.columns.map((column) => quoted(column.header));
  // Excel takes a file whose first two bytes are "ID" for a SYLK file and refuses to open it.
  if (!bom && headers[0]?.startsWith('ID')) headers[0] = `"${headers[0]}"`;

  const text = new TextParts();
  if (bom) text.add(BYTE_ORDER_MARK);
  text.add(line(headers.join(delimiter)));
  for await (const row of sheet.rows) {
    const width = Math.max(row.length, types.length);
    let fields = '';
    for (let c = 0; c < width; c++) {
      if (c > 0) fields += delimiter;
      const type = types[c];
      const value = typedValue(row[c], type);
      if (value === null) continue;
      if (typeof value === 'string') fields += quoted(value);
      else if (typeof value === 'number') fields += String(value);
      else if (typeof value === 'boolean') fields += booleanText(value);
      else fields += dateText(value, showsTime(value, type));
    }
    text.add(line(fields));
  }
  return new Blob(text.parts(), { type: 'text/csv;charset=utf-8' });
};
