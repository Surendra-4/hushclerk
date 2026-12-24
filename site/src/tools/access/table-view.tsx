import type { AccessCell, TableInfo } from '@odt/access';
import { useMemo } from 'preact/hooks';
import { counted, DataGrid, EmptyState, Notice } from '../../ui';
import { gridColumns } from './grid-columns';
import { missingRows, rowsProblem } from './problems';
import type { AccessStore } from './store';
import type { TableEntry } from './table-entries';
import { TablePick } from './table-list';
import { linkedTableText, tableSize } from './words';

/** Stands in for a row that could not be read: its cells are drawn blank beside its number. */
const UNREAD: AccessCell[] = [];

interface RowsProps {
  store: AccessStore;
  table: TableInfo;
  /** Whether the file has lost some of the table's rows. */
  incomplete: boolean;
}

/** The rows of a table, fetched from the worker as they scroll into view. */
function Rows({ store, table, incomplete }: RowsProps) {
  // Reading it is what draws the grid again when rows arrive.
  const arrivals = store.rowsChanged.value;
  const columns = useMemo(() => gridColumns(table), [table]);
  const lost = useMemo(() => store.someRowsFailed(), [store, arrivals]);
  // What the worker could not fetch outranks what the file no longer has: it needs something done.
  const problem = lost ? rowsProblem(table.name) : incomplete ? missingRows(table.name) : undefined;

  return (
    <>
      <div class="access-table-bar">
        <h3>{table.name}</h3>
        <span class="side-note">{tableSize(table)}</span>
      </div>
      {problem !== undefined && (
        <div class="access-note">
          <Notice tone="warning" title={problem.message}>
            <p>{problem.advice}</p>
          </Notice>
        </div>
      )}
      {table.rowCount === 0 ? (
        <EmptyState
          icon="table"
          title="This table has no rows"
          text={`It is set up with ${counted(table.columns.length, 'column')}, and nothing has been entered in it.`}
        />
      ) : (
        <div class="access-table-body" data-rows="">
          <DataGrid
            key={table.name}
            label={`Rows of ${table.name}`}
            columns={columns}
            rowCount={table.rowCount}
            row={(index) => store.row(index) ?? (store.rowFailed(index) ? UNREAD : undefined)}
            onRange={store.showRows}
          />
        </div>
      )}
    </>
  );
}

export interface TableViewProps {
  store: AccessStore;
  entries: readonly TableEntry[];
  /** The table that is open, if the database names any. */
  entry: TableEntry | undefined;
}

/** The open table: its rows, or the reason this file has none of them to show. */
export function TableView({ store, entries, entry }: TableViewProps) {
  return (
    <div class="access-table">
      <TablePick entries={entries} selected={entry?.name} onSelect={store.showTable} />
      {entry === undefined && (
        <EmptyState
          icon="database"
          title="This database has no tables"
          text="Forms, reports and queries are not shown: only tables hold data, and this file has none."
        />
      )}
      {entry?.kind === 'table' && <Rows store={store} table={entry.table} incomplete={entry.incomplete} />}
      {entry?.kind === 'linked' && (
        <EmptyState icon="link" title={`${entry.name} is a linked table`} text={linkedTableText(entry.source)} />
      )}
      {entry?.kind === 'unreadable' && (
        <EmptyState
          icon="alert"
          title={`${entry.name} cannot be read`}
          text="The part of the file that describes this table is damaged. The other tables are not affected."
        />
      )}
    </div>
  );
}
