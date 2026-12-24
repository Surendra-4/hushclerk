/**
 * Compares this package with mdbtools on every database of the corpus: the same tables, the same
 * number of rows, the same value in every cell. Run it on a machine that has mdbtools:
 *
 *   npx tsx packages/access/scripts/cross-check.ts [file or folder ...]
 *
 * With no argument it walks packages/access/corpus. It prints the tables that differ and a
 * summary; the exit code is 1 when any table differs in more than the order of its rows.
 *
 * The two tools show some stored values differently, and mdbtools 1.0 cannot show others. The
 * comparison allows for exactly these:
 * - mdb-export prints an empty text and Null alike, and cuts text at a NUL character;
 * - it prints "?" for a byte that has no letter in the file's code page, and "??" for a character
 *   outside the Basic Multilingual Plane;
 * - it prints a double with 16 significant digits, one short of telling all doubles apart, and a
 *   GUID without its last dash;
 * - rich text and hyperlinks are passed through this package's own clean-up before comparing;
 * - OLE and binary values are compared by size.
 * Not compared at all, and listed at the end: calculated columns, which mdbtools reads as noise;
 * attachment and multi-value columns, where it prints an internal id; Large Number and Date/Time
 * Extended, which it does not decode; and dates it prints as "1900-01-00", which is what it does
 * with years its C library cannot format.
 */
import { spawn, spawnSync } from 'node:child_process';
import { openAsBlob, readdirSync, statSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import {
  AccessError,
  closeDatabase,
  openDatabase,
  readRows,
  type AccessCell,
  type ColumnInfo,
  type DatabaseInfo,
  type TableInfo,
} from '../src/index';
import { byteSize } from '../src/byte-size';
import { hyperlinkText } from '../src/hyperlink';
import { plainText } from '../src/rich-text';

const CORPUS = resolve(import.meta.dirname, '../corpus');
const DATE_FORMAT = '%Y-%m-%d %H:%M:%S';
const BATCH = 5000;
/** Tables up to this size are also compared without regard to row order when their order differs. */
const UNORDERED_LIMIT = 200_000;
const SAMPLES_PER_TABLE = 3;
const UNFORMATTED_DATE = '1900-01-00 00:00:00';

/** Passwords of the corpus files that have one, from the test suites they come from. */
const PASSWORDS: Readonly<Record<string, string>> = {
  'db2007-oldenc.accdb': 'Test123',
  'db2007-enc.accdb': 'Test123',
  'db2013-enc.accdb': '1234',
  'db-nonstandard.accdb': 'password',
  'office-agile-4.2.accdb': 'password',
  'office-agile-4.4.accdb': 'password',
  'V2000_with-password.mdb': 'password',
  'V2003_with-password.mdb': 'password',
  'V2010_with-password.accdb': 'password',
  'pwd-set.mdb': 'testpassword',
  'pwd2-set.mdb': 'testpassword',
  'encrypted.accdb': 'Test123',
  'password.mdb': 'ucanaccess',
  'members-password.mdb': 's3cret पासवर्ड',
};
/** Access 97 files whose text is not in the code page they record. */
const CODE_PAGES: Readonly<Record<string, number>> = { 'charsetGBK.mdb': 936 };
const CODE_PAGE_NAMES: Readonly<Record<number, string>> = { 936: 'GBK' };

function* databaseFiles(path: string): Generator<string> {
  if (!statSync(path).isDirectory()) {
    yield path;
    return;
  }
  for (const name of readdirSync(path).sort()) {
    const child = join(path, name);
    if (statSync(child).isDirectory()) yield* databaseFiles(child);
    else if (/\.(mdb|accdb|mde|accde)$/i.test(name)) yield child;
  }
}

/** One field of mdb-export's output: unquoted and empty means Null. */
interface Field {
  text: string;
  quoted: boolean;
}

/**
 * Reads mdb-export's CSV from chunks of its output: fields separated by commas, rows by LF, text
 * in double quotes with quotes doubled. Everything inside quotes is kept, line breaks included.
 */
async function* csvRows(chunks: AsyncIterable<string>): AsyncGenerator<Field[]> {
  let row: Field[] = [];
  let field = '';
  let quoted = false;
  let inQuotes = false;
  /** A quote seen inside quotes: the next character says whether it closes them or is one of a doubled pair. */
  let pendingQuote = false;
  for await (const chunk of chunks) {
    for (const char of chunk) {
      if (pendingQuote) {
        pendingQuote = false;
        if (char === '"') {
          field += '"';
          continue;
        }
        inQuotes = false;
      }
      if (inQuotes) {
        if (char === '"') pendingQuote = true;
        else field += char;
      } else if (char === '"') {
        inQuotes = true;
        quoted = true;
      } else if (char === ',' || char === '\n') {
        row.push({ text: field, quoted });
        field = '';
        quoted = false;
        if (char === '\n') {
          yield row;
          row = [];
        }
      } else {
        field += char;
      }
    }
  }
  if (field !== '' || quoted || row.length > 0) {
    row.push({ text: field, quoted });
    yield row;
  }
}

/** mdb-export's output for a table, as text chunks. */
function exported(file: string, table: string): AsyncIterable<string> {
  const child = spawn('mdb-export', ['-D', DATE_FORMAT, '-T', DATE_FORMAT, '-b', 'hex', file, table], {
    env: environment(file),
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  child.stdout.setEncoding('utf8');
  return child.stdout;
}

/** Splits the first line off a stream of text. */
async function firstLine(chunks: AsyncIterable<string>): Promise<{ line: string; rest: AsyncIterable<string> }> {
  const iterator = chunks[Symbol.asyncIterator]();
  let seen = '';
  for (let next = await iterator.next(); next.done !== true; next = await iterator.next()) {
    seen += next.value;
    const end = seen.indexOf('\n');
    if (end >= 0) {
      const remainder = seen.slice(end + 1);
      const rest = (async function* (): AsyncGenerator<string> {
        yield remainder;
        for (let more = await iterator.next(); more.done !== true; more = await iterator.next()) yield more.value;
      })();
      return { line: seen.slice(0, end), rest };
    }
  }
  return { line: seen, rest: (async function* (): AsyncGenerator<string> {})() };
}

/**
 * The order of columns in mdb-export's header line. The line is the names joined by commas with
 * no quoting, and a name may itself hold a comma or a quote, so it is matched against the names
 * this package found instead of being split.
 */
function headerOrder(line: string, names: readonly string[]): number[] | undefined {
  const order: number[] = [];
  const used = new Set<number>();
  const match = (at: number): boolean => {
    if (at >= line.length) return at === line.length + 1 || line === '';
    for (let index = 0; index < names.length; index++) {
      const name = names[index];
      if (used.has(index) || !line.startsWith(name, at)) continue;
      const after = at + name.length;
      if (after !== line.length && line[after] !== ',') continue;
      used.add(index);
      order.push(index);
      if (match(after + 1)) return true;
      used.delete(index);
      order.pop();
    }
    return false;
  };
  return match(0) ? order : undefined;
}

function environment(file: string): NodeJS.ProcessEnv {
  const codePage = CODE_PAGES[basename(file)];
  return codePage === undefined ? process.env : { ...process.env, MDB_JET3_CHARSET: CODE_PAGE_NAMES[codePage] };
}

function mdbTables(file: string): string[] | undefined {
  const result = spawnSync('mdb-tables', ['-1', file], { encoding: 'utf8', env: environment(file) });
  if (result.status !== 0 || result.stdout === '') return result.status === 0 ? [] : undefined;
  return result.stdout.split('\n').filter((name) => name !== '');
}

function clockTime(text: string): number {
  const iso = text.length === 8 ? `1899-12-30T${text}Z` : `${text.replace(' ', 'T')}Z`;
  return Date.parse(iso);
}

function canonicalDecimal(text: string): string {
  const negative = text.startsWith('-');
  let digits = negative ? text.slice(1) : text;
  if (digits.includes('.')) digits = digits.replace(/0+$/, '').replace(/\.$/, '');
  digits = digits.replace(/^0+(?=\d)/, '');
  return negative && digits !== '0' ? `-${digits}` : digits;
}

/** Text as mdb-export would print it: cut at a NUL, "?" for what its code page lacks, "??" for an astral character. */
function asExported(text: string): string {
  const end = text.indexOf('\0');
  return (end < 0 ? text : text.slice(0, end)).replace(/[\u{10000}-\u{10ffff}]/gu, '??').replace(/[\u0080-\u009f]/g, '?');
}

function sameText(mine: AccessCell, theirs: string): boolean {
  return typeof mine === 'string' && (mine === theirs || asExported(mine) === theirs);
}

function hexText(hex: string): string {
  return hex.replace(/../g, (pair) => String.fromCharCode(Number.parseInt(pair, 16)));
}

/** Whether mdb-export's field and this package's cell show the same stored value. Undefined: not comparable. */
function sameValue(theirs: Field, mine: AccessCell, column: ColumnInfo): boolean | undefined {
  if (column.typeLabel.endsWith('calculated')) return undefined;
  if (['attachment', 'multi-value', 'date-time-extended', 'big-integer'].includes(column.type)) return undefined;
  if (column.type === 'yes-no') return mine === (theirs.text === '1');
  // mdb-export prints nothing for Null and for a value of no length.
  if (theirs.text === '' || mine === null) return theirs.text === '' && (mine === null || mine === '');

  switch (column.type) {
    case 'text':
      return sameText(mine, theirs.text);
    case 'long-text':
      return sameText(mine, column.typeLabel.includes('rich text') ? plainText(theirs.text) : theirs.text);
    case 'hyperlink':
      return sameText(mine, hyperlinkText(theirs.text));
    case 'single':
      return typeof mine === 'number' && Math.fround(mine) === Math.fround(Number(theirs.text));
    case 'double':
      return typeof mine === 'number' && (mine === Number(theirs.text) || Number(mine.toPrecision(16)) === Number(theirs.text));
    case 'currency':
    case 'decimal':
      if (typeof mine === 'number') return mine === Number(theirs.text);
      return typeof mine === 'string' && canonicalDecimal(mine) === canonicalDecimal(theirs.text);
    case 'date-time': {
      if (theirs.text === UNFORMATTED_DATE) return undefined;
      return (mine instanceof Date ? mine.getTime() : clockTime(String(mine))) === clockTime(theirs.text);
    }
    case 'guid':
      // In hex mode mdb-export prints the characters of the GUID in hex, and it leaves out the last dash.
      return typeof mine === 'string' && mine.replaceAll('-', '') === hexText(theirs.text).replaceAll('-', '').toUpperCase();
    case 'ole-object':
      return mine === `[OLE object, ${byteSize(theirs.text.length / 2)}]`;
    case 'binary':
      return mine === `[Binary data, ${byteSize(theirs.text.length / 2)}]`;
    default:
      return mine === Number(theirs.text);
  }
}

function shown(cell: AccessCell): string {
  const text = cell instanceof Date ? cell.toISOString() : JSON.stringify(cell);
  return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

interface TableResult {
  rows: number;
  cells: number;
  skippedColumns: string[];
  /** The tools disagree. */
  differences: string[];
  /** Every row matches a row of the other tool, but not in the same position. */
  reordered: boolean;
}

/** For each column of this package's table, its position in mdb-export's rows, or -1. */
function columnPlaces(line: string, names: readonly string[]): number[] {
  const split = line.split(',');
  const places = names.map((name) => split.indexOf(name));
  if (!places.includes(-1)) return places;
  const order = headerOrder(line, names);
  return order === undefined ? places : names.map((_, index) => order.indexOf(index));
}

const NULL_FIELD: Field = { text: '', quoted: false };

async function compareTable(file: string, info: DatabaseInfo, table: TableInfo): Promise<TableResult> {
  const result: TableResult = { rows: 0, cells: 0, skippedColumns: [], differences: [], reordered: false };
  const { line, rest } = await firstLine(exported(file, table.name));
  const places = columnPlaces(line, table.columns.map((column) => column.name));
  table.columns.forEach((column, index) => {
    if (places[index] < 0) result.differences.push(`column "${column.name}" is missing from mdb-export`);
  });

  const skipped = new Set<string>();
  const samples: string[] = [];
  let differingCells = 0;
  let mine: AccessCell[][] = [];
  let batchStart = 0;
  // Small tables are kept whole so that a different order of rows can be told from different rows.
  const keep = table.rowCount <= UNORDERED_LIMIT;
  const theirRows: Field[][] = [];

  for await (const theirs of csvRows(rest)) {
    const index = result.rows++;
    if (keep) theirRows.push(theirs);
    if (index >= batchStart + mine.length) {
      batchStart = index;
      mine = index < table.rowCount ? readRows(info.id, table.name, index, BATCH) : [];
    }
    const row = mine[index - batchStart];
    if (row === undefined) continue;
    table.columns.forEach((column, c) => {
      if (places[c] < 0) return;
      const field = theirs[places[c]] ?? NULL_FIELD;
      const same = sameValue(field, row[c], column);
      if (same === undefined) {
        skipped.add(column.name);
        return;
      }
      result.cells++;
      if (same) return;
      differingCells++;
      if (samples.length < SAMPLES_PER_TABLE) {
        samples.push(`row ${index} "${column.name}" (${column.typeLabel}): mdb-export ${shown(field.text)} / here ${shown(row[c])}`);
      }
    });
  }

  result.skippedColumns = [...skipped];
  if (result.rows !== table.rowCount) {
    result.differences.push(`mdb-export gives ${result.rows} rows, this package ${table.rowCount}`);
  } else if (differingCells > 0) {
    if (keep && sameRowsInAnotherOrder(theirRows, readRows(info.id, table.name, 0, table.rowCount), table.columns, places)) {
      result.reordered = true;
    } else {
      result.differences.push(`${differingCells} cells differ; ${samples.join('; ')}`);
    }
  }
  return result;
}

/** Whether every row of one tool can be paired with an equal row of the other. */
function sameRowsInAnotherOrder(
  theirs: readonly Field[][],
  mine: readonly AccessCell[][],
  columns: readonly ColumnInfo[],
  places: readonly number[],
): boolean {
  const unmatched = new Set(mine.keys());
  for (const row of theirs) {
    let found = -1;
    for (const candidate of unmatched) {
      const matches = columns.every(
        (column, c) => places[c] < 0 || sameValue(row[places[c]] ?? NULL_FIELD, mine[candidate][c], column) !== false,
      );
      if (matches) {
        found = candidate;
        break;
      }
    }
    if (found < 0) return false;
    unmatched.delete(found);
  }
  return unmatched.size === 0;
}

async function main(): Promise<void> {
  const targets = process.argv.slice(2).map((path) => resolve(path));
  const files = (targets.length === 0 ? [CORPUS] : targets).flatMap((path) => [...databaseFiles(path)]);
  const totals = { files: 0, opened: 0, compared: 0, tables: 0, rows: 0, cells: 0, differing: 0, reordered: 0 };
  const notOpened: string[] = [];
  const notComparable: string[] = [];
  const reordered: string[] = [];
  const skippedColumns: string[] = [];

  for (const file of files) {
    totals.files++;
    const label = relative(CORPUS, file).startsWith('..') ? file : relative(CORPUS, file);
    const name = basename(file);
    let info: DatabaseInfo;
    try {
      info = await openDatabase(await openAsBlob(file), { password: PASSWORDS[name], codePage: CODE_PAGES[name] });
    } catch (error) {
      notOpened.push(`${label}: ${error instanceof AccessError ? `${error.code}: ${error.message}` : String(error)}`);
      continue;
    }
    totals.opened++;
    const theirTables = mdbTables(file);
    if (theirTables === undefined) {
      notComparable.push(`${label} [${info.format}]: ${info.tables.length} tables, ${info.tables.reduce((sum, table) => sum + table.rowCount, 0)} rows here`);
      closeDatabase(info.id);
      continue;
    }
    totals.compared++;

    const lines: string[] = [];
    const ownNames = new Set(info.tables.map((table) => table.name));
    for (const table of theirTables) {
      // Access hides these by name; so does this package. mdbtools goes by a flag alone.
      if (!ownNames.has(table) && !/^(msys|usys|~)/i.test(table) && !info.unreadableTables.includes(table)) {
        lines.push(`  ${table}: listed by mdb-tables only`);
      }
    }
    for (const table of info.unreadableTables) lines.push(`  ${table}: unreadable here`);
    for (const table of info.tables) {
      if (!theirTables.includes(table.name)) {
        lines.push(`  ${table.name}: listed here only`);
        continue;
      }
      const result = await compareTable(file, info, table);
      totals.tables++;
      totals.rows += result.rows;
      totals.cells += result.cells;
      for (const column of result.skippedColumns) skippedColumns.push(`${label} ${table.name}.${column}`);
      if (result.reordered) {
        totals.reordered++;
        reordered.push(`${label} ${table.name}`);
      }
      if (result.differences.length > 0) {
        totals.differing++;
        lines.push(`  ${table.name}: ${result.differences.join(' | ')}`);
      }
    }
    closeDatabase(info.id);
    if (lines.length > 0) console.log(`${label} [${info.format}]\n${lines.join('\n')}`);
  }

  const section = (title: string, lines: readonly string[]): void => {
    console.log(`\n${title} (${lines.length})`);
    for (const line of lines) console.log(`  ${line}`);
  };
  section('Not opened by this package', notOpened);
  section('Opened here but not by mdbtools, so not compared', notComparable);
  section('Tables with the same rows in a different order', reordered);
  section('Columns with cells left out of the comparison', skippedColumns);
  console.log(
    `\n${totals.files} files: ${totals.opened} opened here, ${totals.compared} compared with mdbtools. ` +
      `${totals.tables} tables, ${totals.rows} rows, ${totals.cells} cells compared. ` +
      `${totals.differing} tables differ; ${totals.reordered} more differ only in row order.`,
  );
  process.exitCode = totals.differing > 0 ? 1 : 0;
}

await main();
