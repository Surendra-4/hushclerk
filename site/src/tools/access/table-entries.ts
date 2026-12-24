import type { DatabaseInfo, TableInfo } from '@odt/access';

/** One name in the list of tables: a table with rows to show, or one whose rows this file cannot give. */
export type TableEntry =
  /** `incomplete` when the file has lost some of its rows; those that remain are counted and shown. */
  | { kind: 'table'; name: string; table: TableInfo; incomplete: boolean }
  /** Its rows are kept in another file or on a server; `source` says where. */
  | { kind: 'linked'; name: string; source: string }
  /** Its definition is damaged, so nothing of it can be read. */
  | { kind: 'unreadable'; name: string };

/** A list longer than this gets a field to filter it by name. */
export const FILTER_ABOVE = 12;

/** The engine's own order: without regard to case, and "Table 2" before "Table 10". */
const byName = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

/** Every table the database names, in one list by name, as Access lists local and linked tables together. */
export function tableEntries(database: DatabaseInfo): TableEntry[] {
  const incomplete = new Set(database.incompleteTables);
  const entries: TableEntry[] = [
    ...database.tables.map(
      (table): TableEntry => ({ kind: 'table', name: table.name, table, incomplete: incomplete.has(table.name) }),
    ),
    ...database.linkedTables.map(({ name, source }): TableEntry => ({ kind: 'linked', name, source })),
    ...database.unreadableTables.map((name): TableEntry => ({ kind: 'unreadable', name })),
  ];
  return entries.sort((a, b) => byName.compare(a.name, b.name));
}

/** The entries whose name holds what was typed, whatever its capitals. Typing nothing keeps them all. */
export function filterEntries(entries: readonly TableEntry[], typed: string): TableEntry[] {
  const wanted = typed.trim().toLowerCase();
  return entries.filter((entry) => entry.name.toLowerCase().includes(wanted));
}

/**
 * The entry an arrow, Home or End key moves to from `current`, or undefined for any other key and
 * for an empty list. From an entry that the filter has hidden, the arrows go to the first shown.
 */
export function entryAfterKey(entries: readonly TableEntry[], current: string | undefined, key: string): string | undefined {
  const last = entries.length - 1;
  const at = entries.findIndex((entry) => entry.name === current);
  let next: number;
  switch (key) {
    case 'ArrowDown':
      next = Math.min(at + 1, last);
      break;
    case 'ArrowUp':
      next = Math.max(at - 1, 0);
      break;
    case 'Home':
      next = 0;
      break;
    case 'End':
      next = last;
      break;
    default:
      return undefined;
  }
  return entries[next]?.name;
}
