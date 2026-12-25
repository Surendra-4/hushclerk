import { useRef, useState } from 'preact/hooks';
import { DataGrid, formatCount } from '..';
import type { GridColumn } from '..';
import { customers, logLine } from './sample-data';
import type { Customer, LogLine } from './sample-data';
import { Section, Specimen } from './specimen';

const money = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const customerColumns: readonly GridColumn<Customer>[] = [
  { key: 'id', header: 'ID', width: 5, align: 'end' },
  { key: 'name', header: 'Name', width: { min: 11, grow: 2 } },
  { key: 'city', header: 'City', width: { min: 7 } },
  { key: 'email', header: 'Email', width: { min: 14, grow: 3 } },
  { key: 'orders', header: 'Orders', width: 6, align: 'end', cell: (row) => formatCount(row.orders) },
  { key: 'balance', header: 'Balance', width: 8, align: 'end', cell: (row) => money.format(row.balance) },
  { key: 'joined', header: 'Joined', width: 8 },
];

const logColumns: readonly GridColumn<LogLine>[] = [
  { key: 'line', header: 'Line', width: 7, align: 'end', cell: (row) => formatCount(row.line) },
  { key: 'time', header: 'Time', width: 6 },
  { key: 'file', header: 'File', width: { min: 14 } },
  { key: 'change', header: 'Change', width: { min: 20, grow: 2 } },
];

const LOG_LINES = 1_000_000;
const PAGE = 200;
/** How long a page of the made-up log takes to arrive, in milliseconds. */
const FETCH_TIME = 400;

function CustomerTable() {
  const [selected, setSelected] = useState<number | null>(null);
  const [opened, setOpened] = useState<number | null>(null);
  const chosen = selected === null ? undefined : customers[selected];
  const activated = opened === null ? undefined : customers[opened];

  return (
    <>
      <div class="kit-box kit-table">
        <DataGrid
          label="Customers"
          columns={customerColumns}
          rows={customers}
          selected={selected}
          onSelect={setSelected}
          onActivate={setOpened}
          emptyText="empty"
        />
      </div>
      <p class="kit-note" aria-live="polite">
        {chosen === undefined
          ? `${formatCount(customers.length)} rows. Click a row, or focus the table and use the arrow keys.`
          : `Row ${formatCount((selected ?? 0) + 1)} of ${formatCount(customers.length)} is selected: ${chosen.name}, ${chosen.city}.`}
        {activated !== undefined && ` Enter or a double click last opened ${activated.name}.`}
      </p>
    </>
  );
}

function LogTable() {
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(new Set());
  const fetching = useRef(new Set<number>());

  const fetchRange = (start: number, end: number): void => {
    for (let page = Math.floor(start / PAGE); page * PAGE < end; page++) {
      if (loaded.has(page) || fetching.current.has(page)) continue;
      fetching.current.add(page);
      setTimeout(() => {
        fetching.current.delete(page);
        setLoaded((before) => new Set(before).add(page));
      }, FETCH_TIME);
    }
  };

  return (
    <div class="kit-box kit-table">
      <DataGrid
        label="Change log"
        columns={logColumns}
        rowCount={LOG_LINES}
        row={(index) => (loaded.has(Math.floor(index / PAGE)) ? logLine(index) : undefined)}
        onRange={fetchRange}
      />
    </div>
  );
}

/** The gallery's tables: rows held whole, and rows fetched as they come into view. */
export function TableGallery() {
  return (
    <Section title="Tables">
      <Specimen
        title="DataGrid with its rows in an array"
        note="Fixed and flexible columns, numbers set to the right, and a muted word where a row has no value. The grid fills a parent that has a height, and in one that has none it is as tall as its rows. Narrow the window and the table scrolls sideways inside its own box."
      >
        <CustomerTable />
      </Specimen>
      <Specimen
        title="DataGrid with a million rows, fetched as they come into view"
        note="Rows are asked for through onRange and drawn as placeholders until row() returns them. Drag the scrollbar to the end: the last line is 1,000,000."
      >
        <LogTable />
      </Specimen>
      <Specimen title="Rows that have not arrived" note="What a row looks like for as long as row() returns undefined.">
        <div class="kit-box fitted-table">
          <DataGrid label="Change log, loading" columns={logColumns} rowCount={5} row={() => undefined} />
        </div>
      </Specimen>
    </Section>
  );
}
