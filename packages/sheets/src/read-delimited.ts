import { SheetError } from './sheet-error';

const QUOTE = 0x22;
const LF = 0x0a;
const CR = 0x0d;

const DELIMITERS = [',', ';', '\t', '|'];
/** How much of the text is looked at to tell the delimiter. */
const SAMPLE_LENGTH = 1 << 16;
/** A first line such as "sep=;" names the delimiter, a convention Excel introduced. */
const DELIMITER_LINE = /^sep=([^\r\n])(?:\r\n?|\n|$)/;

/**
 * UTF-8 or UTF-16 when a byte-order mark says so, UTF-8 when the bytes are valid UTF-8, and
 * otherwise Windows-1252, the code page of Excel's plain "CSV" in Western editions.
 */
function decode(bytes: Uint8Array): string {
  const [b0, b1, b2] = bytes;
  if (b0 === 0xef && b1 === 0xbb && b2 === 0xbf) return new TextDecoder('utf-8').decode(bytes);
  if (b0 === 0xff && b1 === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (b0 === 0xfe && b1 === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/**
 * Splits delimited text into records of fields, as RFC 4180 describes them and a little more
 * leniently: any of CRLF, LF and CR ends a record, a quote inside an unquoted field is an ordinary
 * character, and text after a closing quote is kept.
 */
function parseRecords(text: string, delimiter: string): string[][] {
  const separator = delimiter.charCodeAt(0);
  const end = text.length;
  const records: string[][] = [];
  let record: string[] = [];
  let at = 0;
  while (at < end) {
    let quoted = '';
    if (text.charCodeAt(at) === QUOTE) {
      at++;
      for (;;) {
        const close = text.indexOf('"', at);
        if (close < 0) {
          quoted += text.slice(at);
          at = end;
          break;
        }
        quoted += text.slice(at, close);
        at = close + 1;
        if (text.charCodeAt(at) !== QUOTE) break;
        quoted += '"';
        at++;
      }
    }
    const start = at;
    while (at < end) {
      const unit = text.charCodeAt(at);
      if (unit === separator || unit === LF || unit === CR) break;
      at++;
    }
    record.push(quoted + text.slice(start, at));
    if (at >= end) break;

    if (text.charCodeAt(at) === separator) {
      at++;
      // A delimiter that ends the text still has a field after it, an empty one.
      if (at >= end) record.push('');
      continue;
    }
    at += text.charCodeAt(at) === CR && text.charCodeAt(at + 1) === LF ? 2 : 1;
    records.push(record);
    record = [];
  }
  if (record.length > 0) records.push(record);
  return records;
}

/**
 * The delimiter that splits the largest share of the records into the same number of fields, more
 * than one: the right one gives every row of a table that number, a wrong one gives a count that
 * varies with the text. Among equals the one giving more fields wins, then the more common one.
 */
function detectDelimiter(text: string): string {
  const sample = text.slice(0, SAMPLE_LENGTH);
  let best = { delimiter: ',', share: 0, fields: 0 };
  for (const delimiter of DELIMITERS) {
    const records = parseRecords(sample, delimiter);
    // The sample may end in the middle of a record.
    if (sample.length < text.length) records.pop();
    // Blank lines say nothing about the delimiter.
    const filled = records.filter((record) => record.length > 1 || record[0] !== '');
    const recordsByFields = new Map<number, number>();
    for (const { length } of filled) {
      if (length > 1) recordsByFields.set(length, (recordsByFields.get(length) ?? 0) + 1);
    }
    for (const [fields, count] of recordsByFields) {
      const share = count / filled.length;
      if (share > best.share || (share === best.share && fields > best.fields)) {
        best = { delimiter, share, fields };
      }
    }
  }
  return best.delimiter;
}

/**
 * Reads delimited text of any encoding and delimiter this package detects. Rows come out as
 * `readSheetRows` gives them: no empty fields at the end of a row, a blank line as an empty row,
 * no empty rows at the end.
 */
export function readDelimited(bytes: Uint8Array): string[][] {
  const text = decode(bytes);
  // No text file has NUL characters, so this is some binary format.
  if (text.includes('\u0000')) {
    throw new SheetError('unsupported-format', 'The file is neither a workbook nor delimited text');
  }
  const named = DELIMITER_LINE.exec(text);
  const records =
    named === null
      ? parseRecords(text, detectDelimiter(text))
      : parseRecords(text.slice(named[0].length), named[1]);
  for (const record of records) {
    while (record.at(-1) === '') record.pop();
  }
  while (records.at(-1)?.length === 0) records.pop();
  return records;
}
