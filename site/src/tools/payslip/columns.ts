/** A sheet read as an employee list: its column headings, and one row per employee under them. */
export interface ListTable {
  headers: string[];
  /** Rows as the reader gives them: a row ends at its last value, and a blank row is empty. */
  rows: string[][];
}

/** Which column of the list holds what. Undefined where the list has no such column. */
export interface ListColumns {
  name: number | undefined;
  id: number | undefined;
  password: number | undefined;
}

const PERSON = '(?:employee|emp|staff|worker|associate|member|personnel)';
const NUMBER = '(?:id|code|no|number|num)';

/**
 * The headings that name each kind of column, the surest first. They are matched against a heading
 * in small letters with its punctuation turned into spaces, so "Emp. Code" reads "emp code".
 *
 * Each is anchored at both ends on purpose: "Email ID", "Bank Name", "Father's Name" and "PF No."
 * hold a word of the vocabulary and are none of these columns.
 */
const HEADINGS: Record<keyof ListColumns, readonly RegExp[]> = {
  id: [
    new RegExp(`^${PERSON} ?${NUMBER}(?: (?:no|number))?$`),
    /^(?:id|code|e ?code|payroll (?:id|no|number)|token (?:no|number))$/,
  ],
  name: [
    new RegExp(`^(?:${PERSON}(?: s)?|full) ?name$|^name of (?:the )?${PERSON}$`),
    /^name$/,
    new RegExp(`^${PERSON}$`),
  ],
  password: [
    /^(?:(?:pdf|payslip|file) )?(?:password|passcode|pwd)$/,
    /^pan(?: card)?(?: (?:no|number|num))?$/,
    /^(?:dob|d o b|date of birth|birth ?date|birthday)$/,
  ],
};

const simplify = (heading: string): string =>
  heading
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Says which columns hold the name, the employee ID and the password, going by the headings. Where
 * two columns could be the same thing the surer heading wins, then the one further left: a list
 * with both "PAN" and "DOB" is taken to use the PAN.
 */
export function guessColumns(headers: readonly string[]): ListColumns {
  const simple = headers.map(simplify);
  const find = (kind: keyof ListColumns): number | undefined => {
    for (const heading of HEADINGS[kind]) {
      const column = simple.findIndex((text) => heading.test(text));
      if (column !== -1) return column;
    }
    return undefined;
  };
  return { name: find('name'), id: find('id'), password: find('password') };
}

/**
 * Whether the first row of a sheet reads as headings. A row with a heading this tool knows is one;
 * failing that, a row with a digit in it is taken for an employee, since IDs, PANs and dates all
 * have digits and headings hardly ever do.
 */
export function looksLikeHeader(firstRow: readonly string[]): boolean {
  const { name, id, password } = guessColumns(firstRow);
  if (name !== undefined || id !== undefined || password !== undefined) return true;
  return !firstRow.some((cell) => /\p{N}/u.test(cell));
}

/** A column as a spreadsheet letters it: A to Z, then AA. */
export function columnLetter(column: number): string {
  let letters = '';
  for (let rest = column; rest >= 0; rest = Math.floor(rest / 26) - 1) {
    letters = String.fromCharCode(65 + (rest % 26)) + letters;
  }
  return letters;
}

/**
 * Cuts a sheet into headings and employee rows. A column without a heading, and every column of a
 * sheet that has no header row, is called by its letter: "Column C".
 */
export function listTable(sheetRows: string[][], headerRow: boolean): ListTable {
  const width = sheetRows.reduce((widest, row) => Math.max(widest, row.length), 0);
  const titles = headerRow ? (sheetRows[0] ?? []) : [];
  return {
    headers: Array.from(
      { length: width },
      (_, column) => (titles[column] ?? '').trim() || `Column ${columnLetter(column)}`,
    ),
    rows: headerRow ? sheetRows.slice(1) : sheetRows,
  };
}

/** The text of one cell, trimmed; '' where the row is too short to have it or no column is chosen. */
export function cellText(table: ListTable, row: number, column: number | undefined): string {
  return column === undefined ? '' : (table.rows[row]?.[column] ?? '').trim();
}

/** The rows that are employees: those with a name or an ID. The engine passes over the others too. */
export function employeeRows(table: ListTable, { name, id }: Pick<ListColumns, 'name' | 'id'>): number[] {
  const rows: number[] = [];
  for (let row = 0; row < table.rows.length; row++) {
    if (cellText(table, row, id) !== '' || cellText(table, row, name) !== '') rows.push(row);
  }
  return rows;
}

/** What to call an employee in a sentence: "Ramesh Kumar (EMP001)", or whichever of the two the list has. */
export function employeeLabel(table: ListTable, { name, id }: Pick<ListColumns, 'name' | 'id'>, row: number): string {
  const called = cellText(table, row, name);
  const numbered = cellText(table, row, id);
  if (called !== '' && numbered !== '') return `${called} (${numbered})`;
  return called || numbered || `row ${row + 1}`;
}
