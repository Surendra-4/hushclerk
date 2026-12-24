import { createNsScanner } from '@odt/xml';
import { addScope } from '../common/scopes';
import type { PartSession } from '../core/contract';
import { canonicalNs, NS_SPREADSHEET } from '../core/namespaces';
import type { MatchLocation } from '../types';
import { FIXED_REASONS } from './fixed-rows';
import { CELL_LIMIT, CELL_TEXT, readRichString } from './rich-string';
import type { StringUses } from './string-uses';

/**
 * Walks the shared string table, where the text of most cells lives. Each string is a scope that
 * counts for as many matches as there are cells showing it. A string that a fixed cell shows, a
 * table column header say, is a fixed scope: every cell that shares it stays as it is, and so does
 * a chart label copied from it.
 *
 * `uses` must be complete: the sheets are walked first.
 */
export function walkSharedStrings(session: PartSession, uses: StringUses, sheetNames: readonly string[]): void {
  const scanner = createNsScanner(session.src);
  let ns: string | undefined;
  let index = 0;
  while (scanner.next()) {
    const kind = scanner.kind;
    if (kind !== 'open' && kind !== 'empty') continue;
    if (scanner.depth === 1) {
      if (canonicalNs(scanner.ns) !== NS_SPREADSHEET) return;
      ns = scanner.ns;
    } else if (scanner.depth === 2 && scanner.ns === ns && scanner.local === 'si') {
      const item = index++;
      if (kind === 'empty') continue;
      const string = readRichString(scanner);
      if (string.slots.length === 0) continue;
      const count = uses.count(item);
      const role = uses.role(item);
      const where: MatchLocation = {
        kind: 'cell',
        // Worked out when it is read: a table can hold a million strings, and few of them match a rule.
        get label() {
          const cells = uses.cells(item, sheetNames);
          if (role === undefined) return cellsLabel(count, cells);
          return count === 1 ? cells[0] : `${cells[0]} and ${moreCells(count - 1)} with the same text`;
        },
      };
      addScope(session, where, string.slots, {
        occurrences: count,
        group: CELL_TEXT,
        limit: CELL_LIMIT,
        fixed: role === undefined ? string.fixed : FIXED_REASONS[role],
      });
    }
  }
}

/** Where a string shows: every cell of up to three, otherwise the first and how many more there are. */
function cellsLabel(count: number, cells: readonly string[]): string {
  if (count === 0) return 'Stored text that no cell uses';
  return count > cells.length ? `${cells[0]} (+${moreCells(count - 1)})` : cells.join(', ');
}

function moreCells(count: number): string {
  return count === 1 ? '1 more cell' : `${count} more cells`;
}
