/**
 * Writes XER files for the tests: the text P6 would export for a few tables. Only the tests and the
 * script that makes the sample schedule use this; nothing here ships to a visitor.
 */

/** One table of an XER file. */
export interface XerTable {
  /** As P6 names it: "TASK". */
  name: string;
  fields: readonly string[];
  /** One array of values for each row, in the order of `fields`; null leaves a value empty. */
  rows: readonly (readonly (string | number | null)[])[];
}

/** The text of an XER file holding `tables`, with the header line and end marker P6 writes. */
export function xerText(tables: readonly XerTable[]): string {
  const lines = ['ERMHDR\t19.12\t2026-03-16\tProject\tadmin\tAdministrator\tdbxDatabaseNoName\tProject Management\tUSD'];
  for (const table of tables) {
    lines.push(`%T\t${table.name}`, `%F\t${table.fields.join('\t')}`);
    for (const row of table.rows) lines.push(`%R\t${row.map((value) => value ?? '').join('\t')}`);
  }
  lines.push('%E', '');
  return lines.join('\r\n');
}

/** A table written from objects: the fields are those of the first row. */
export function tableOf(name: string, rows: readonly Record<string, string | number | null>[]): XerTable {
  const fields = Object.keys(rows[0] ?? {});
  return { name, fields, rows: rows.map((row) => fields.map((field) => row[field] ?? null)) };
}

/** A date and time the way an XER file writes it: "2026-03-16 08:00". */
export function xerDate(time: number): string {
  return new Date(time).toISOString().slice(0, 16).replace('T', ' ');
}
