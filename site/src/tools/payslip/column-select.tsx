import { Select } from '../../ui/field';
import type { ListColumns } from './columns';
import { columns, setColumn, table } from './store';

export interface ColumnSelectProps {
  /** Which column the visitor is choosing. */
  kind: keyof ListColumns;
}

/** The list's columns to choose one from. The same choice can be offered in more than one place. */
export function ColumnSelect({ kind }: ColumnSelectProps) {
  const chosen = columns.value[kind];
  return (
    <Select
      value={chosen === undefined ? '' : String(chosen)}
      onChange={(event) => {
        const { value } = event.currentTarget;
        setColumn(kind, value === '' ? undefined : Number(value));
      }}
    >
      <option value="">Not in the list</option>
      {(table.value?.headers ?? []).map((heading, column) => (
        <option key={column} value={column}>
          {heading}
        </option>
      ))}
    </Select>
  );
}
