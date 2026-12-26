import { useEffect, useId, useState } from 'preact/hooks';
import { Badge, counted, Field, formatCount, Icon, Select, TextInput } from '../../ui';
import type { IconName } from '../../ui';
import { entryAfterKey, FILTER_ABOVE, filterEntries } from './table-entries';
import type { TableEntry } from './table-entries';

/** A table that has lost rows is marked like one that cannot be read, and keeps its count of the rows that remain. */
function iconOf(entry: TableEntry): IconName {
  if (entry.kind === 'linked') return 'link';
  return entry.kind === 'unreadable' || entry.incomplete ? 'alert' : 'table';
}

export interface TableListProps {
  entries: readonly TableEntry[];
  /** The name of the table that is open. */
  selected: string | undefined;
  onSelect: (name: string) => void;
}

/** What stands at the end of a table's line: its number of rows, or why it has none to show. */
function Mark({ entry }: { entry: TableEntry }) {
  if (entry.kind === 'linked') return <Badge>Linked</Badge>;
  if (entry.kind === 'unreadable') return <Badge tone="warning">Damaged</Badge>;
  return (
    <span class="pick-count">
      {formatCount(entry.table.rowCount)}
      <span class="sr-only">{entry.incomplete ? ' rows, some are missing' : ' rows'}</span>
    </span>
  );
}

/**
 * The tables of the database with their numbers of rows, the open one marked. The arrow, Home
 * and End keys move through it, and a long list can be narrowed by name.
 */
export function TableList({ entries, selected, onSelect }: TableListProps) {
  const [typed, setTyped] = useState('');
  const id = useId();
  const narrowed = entries.length > FILTER_ABOVE;
  const shown = narrowed ? filterEntries(entries, typed) : entries;
  const at = shown.findIndex((entry) => entry.name === selected);
  const optionId = (index: number): string => `${id}-${index}`;
  const selectedId = at < 0 ? undefined : optionId(at);

  // A table reached with the keyboard may lie beyond the edge of the list.
  useEffect(() => {
    if (selectedId !== undefined) document.getElementById(selectedId)?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const next = entryAfterKey(shown, selected, event.key);
    if (next === undefined) return;
    event.preventDefault();
    onSelect(next);
  };

  return (
    <div class="access-tables">
      {narrowed && (
        <div class="access-tables-filter">
          <TextInput
            type="search"
            size="sm"
            placeholder="Filter tables"
            aria-label="Filter tables by name"
            value={typed}
            onInput={(event) => setTyped(event.currentTarget.value)}
          />
        </div>
      )}
      <div class="access-tables-head" aria-hidden="true">
        <span>Table</span>
        <span>Rows</span>
      </div>
      <div
        class="access-table-list scroll"
        role="listbox"
        tabIndex={0}
        aria-label="Tables"
        aria-activedescendant={selectedId}
        onKeyDown={onKeyDown}
      >
        {shown.map((entry, index) => (
          <div
            key={entry.name}
            id={optionId(index)}
            class="pick-item"
            role="option"
            aria-selected={entry.name === selected}
            onClick={() => onSelect(entry.name)}
          >
            <Icon name={iconOf(entry)} size={16} />
            <span class="pick-name" title={entry.name}>
              {entry.name}
            </span>
            <Mark entry={entry} />
          </div>
        ))}
      </div>
      {narrowed && (
        <p class="side-note access-tables-none" role="status">
          {shown.length === 0 && `No table has “${typed.trim()}” in its name.`}
        </p>
      )}
    </div>
  );
}

function optionText(entry: TableEntry): string {
  if (entry.kind === 'linked') return `${entry.name} (linked)`;
  if (entry.kind === 'unreadable') return `${entry.name} (damaged)`;
  const rows = counted(entry.table.rowCount, 'row');
  return entry.incomplete ? `${entry.name} (${rows}, some are missing)` : `${entry.name} (${rows})`;
}

/** The same choice as the browser's own drop-down, which stands in for the list on a narrow screen. */
export function TablePick({ entries, selected, onSelect }: TableListProps) {
  return (
    <div class="workspace-pick access-pick">
      <Field label="Table">
        <Select value={selected} onChange={(event) => onSelect(event.currentTarget.value)}>
          {entries.map((entry) => (
            <option key={entry.name} value={entry.name}>
              {optionText(entry)}
            </option>
          ))}
        </Select>
      </Field>
    </div>
  );
}
